import type { Action, ApprovalStep, Doc, Entity, Field } from '@/config/types';
import { APPROVAL_ENTITIES, BACKREFS, ENTITIES, getEntity } from '@/config';
import { compute } from '@/config/compute';
import { roleLabel, type Role } from '@/config/roles';
import { validate, defaultsFor } from '@/lib/validate';
import { finYear, fmtDate } from '@/lib/format';
import { newId, withTx } from './db';
import { c, S, type Ctx, type Rec } from './ctx';
import { AppError, assert, bad } from './errors';
import { can, fieldVisible, stripColumns, visibleFields, type Verb } from './perm';
import { HOOKS } from './handlers';

/* ------------------------------------------------------------------ hooks */
export interface Hooks {
  /** Runs before every save by a user or the system. May mutate `doc` and throw. */
  beforeSave?: (ctx: Ctx, doc: Rec, prev: Rec | null) => Promise<void> | void;
  afterCreate?: (ctx: Ctx, doc: Rec) => Promise<void>;
  afterUpdate?: (ctx: Ctx, doc: Rec, prev: Rec) => Promise<void>;
  /** Side effects of workflow actions. `approve` runs only on the final approval. */
  actions?: Record<string, (ctx: Ctx, doc: Rec, input: Doc, remarks: string) => Promise<void | { redirect?: string; message?: string; status?: string }>>;
}

export const must = (key: string): Entity => getEntity(key) ?? bad('Unknown record type');
export const masters = (ctx: Ctx) => (name: string) => (name === '@approvals' ? APPROVAL_ENTITIES : ctx.settings.masters[name]);
export function require_(ctx: Ctx, e: Entity, verb: Verb) {
  assert(can(ctx.user.role, ctx.settings, e, verb), `Your role (${roleLabel(ctx.user.role)}) does not have ${verb} access to ${e.plural}.`, 403);
}

/* ----------------------------------------------------------------- scopes */
export function myProjects(ctx: Ctx): Promise<string[]> {
  ctx.scope ??= {};
  return (ctx.scope.projects ??= ctx.user.role === 'auditor' ? Promise.resolve(ctx.user.projects)
    : c(ctx, 'projects').find({ $or: [{ manager: ctx.user.id }, { team: ctx.user.id }] }, { projection: { _id: 1 }, ...S(ctx) }).toArray().then((r) => r.map((x) => x._id)));
}
function myStores(ctx: Ctx): Promise<string[]> {
  ctx.scope ??= {};
  return (ctx.scope.stores ??= c(ctx, 'stores').find({ keepers: ctx.user.id }, { projection: { _id: 1 }, ...S(ctx) }).toArray().then((r) => r.map((x) => x._id)));
}
export const projectScoped = (role: Role) => role === 'pm' || role === 'site';

/** Row-level security. Applied to every read and every write, on the server. */
export async function scopeFilter(ctx: Ctx, e: Entity): Promise<Doc> {
  const { role, id } = ctx.user, and: Doc[] = [];
  const has = (k: string) => e.fields.some((f) => f.key === k && f.type === 'ref');
  if (role === 'client') {
    if (!e.portal || !ctx.user.client) return { _id: '__none__' };
    and.push({ [e.portal.client]: ctx.user.client });
    if (e.portal.where) and.push(e.portal.where);
    if (e.portal.property && ctx.user.properties.length) {
      const p = { [e.portal.property]: { $in: ctx.user.properties } };
      // Company-level documents and invoices carry no property; a property-limited user must not see them.
      and.push(p);
    }
    return { $and: and };
  }
  if (e.self && !e.self.except.includes(role)) {
    const own: Doc = { [e.self.field]: ctx.user.employee ?? '__none__' };
    return own;
  }
  if (role === 'tech' && e.tech) return { [e.tech]: id };
  if (e.key === 'expenses' && !['accounts', 'director', 'super_admin', 'auditor', 'hr'].includes(role)) {
    const or: Doc[] = [{ claimedBy: id }];
    if (role === 'pm') or.push({ project: { $in: await myProjects(ctx) } });
    if (role === 'amc') or.push({ workOrder: { $type: 'string' } });
    return { $or: or };
  }
  const audited = role === 'auditor' && ctx.user.projects.length > 0;
  if (projectScoped(role) || audited) {
    if (e.key === 'projects') and.push({ _id: { $in: await myProjects(ctx) } });
    else if (has('project')) and.push(audited ? { project: { $in: await myProjects(ctx) } } : { $or: [{ project: { $in: await myProjects(ctx) } }, { project: null, createdBy: id }, ...(e.key === 'stores' || e.key === 'equipment' ? [{ project: null }] : [])] });
  }
  if (role === 'store') {
    if (e.key === 'stores') and.push({ _id: { $in: await myStores(ctx) } });
    if (e.stores) { const ids = await myStores(ctx); and.push({ $or: e.stores.map((s) => ({ [s]: { $in: ids } })) }); }
  }
  if (role === 'bd' && e.owner) and.push({ $or: [{ [e.owner]: id }, { createdBy: id }, { [e.owner]: null }] });
  return and.length ? { $and: and } : {};
}

/* ---------------------------------------------------------------- numbers */
export async function nextNo(ctx: Ctx, prefix: string) {
  const fy = finYear(), key = `${prefix}-${fy}`;
  const r = await c(ctx, 'counters').findOneAndUpdate({ _id: key }, { $inc: { n: 1 } }, { upsert: true, returnDocument: 'after', ...S(ctx) });
  return `${key}-${String(r!.n).padStart(4, '0')}`;
}

/* --------------------------------------------------- audit & notifications */
export async function audit(ctx: Ctx, entity: string, doc: Partial<Rec> | null, action: string, summary = '', changes: Doc[] = []) {
  await c(ctx, 'audit').insertOne({ _id: newId(), at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, role: ctx.user.role, entity, docId: doc?._id ?? null, no: doc?.no ?? null, action, summary, changes }, S(ctx));
}
export interface Note { users?: (string | null | undefined)[]; roles?: Role[]; project?: string | null; client?: string | null; property?: string | null; title: string; body?: string; entity?: string; docId?: string; level?: 'info' | 'warning' | 'critical'; dedupe?: string; ask?: boolean }
/** Records with a project are open only to the project's own manager and team. */
const byProject = (e: Entity) => e.key === 'projects' || e.fields.some((f) => f.key === 'project' && f.type === 'ref');
export async function notify(ctx: Ctx, n: Note) {
  const ids = new Set((n.users ?? []).filter(Boolean) as string[]);
  if (n.roles?.length) {
    const users = await c(ctx, 'users').find({ role: { $in: n.roles }, status: 'Active' }, { projection: { role: 1 }, ...S(ctx) }).toArray();
    const p = n.project ? await c(ctx, 'projects').findOne({ _id: n.project }, { projection: { manager: 1, team: 1 }, ...S(ctx) }) : null;
    for (const u of users) if (!projectScoped(u.role) || (p ? p.manager === u._id || p.team?.includes(u._id) : !n.ask || !byProject(must(n.entity!)))) ids.add(u._id);
  }
  if (n.client) {
    const users = await c(ctx, 'users').find({ role: 'client', client: n.client, status: 'Active' }, { projection: { properties: 1 }, ...S(ctx) }).toArray();
    for (const u of users) if (!u.properties?.length || (n.property && u.properties.includes(n.property))) ids.add(u._id);
  }
  ids.delete(ctx.user.id);
  const at = new Date().toISOString();
  for (const user of ids) {
    const row = { user, at, read: false, title: n.title, body: n.body ?? '', entity: n.entity ?? null, docId: n.docId ?? null, level: n.level ?? 'info', ...(n.ask ? { ask: true } : {}), ...(n.dedupe ? { dedupe: n.dedupe } : {}) };
    if (n.dedupe) await c(ctx, 'notifications').updateOne({ user, dedupe: n.dedupe }, { $setOnInsert: { _id: newId(), ...row } }, { upsert: true, ...S(ctx) });
    else await c(ctx, 'notifications').insertOne({ _id: newId(), ...row }, S(ctx));
  }
}

/* ------------------------------------------------- low level for handlers */
export async function load(ctx: Ctx, entity: string, id: string | null | undefined, what?: string): Promise<Rec> {
  const d = id ? await c(ctx, entity).findOne({ _id: id }, S(ctx)) : null;
  return d ?? bad(`${what ?? must(entity).label} not found`);
}
export const find = (ctx: Ctx, entity: string, filter: Doc, opts: Doc = {}) => c(ctx, entity).find(filter, { ...opts, ...S(ctx) }).toArray();
const hist = (ctx: Ctx, action: string, from: string | null, to: string | null, remarks = '') => ({ at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, role: ctx.user.role, action, from, to, remarks });

/** Records that must not count for uniqueness once they are void. */
const activeFlag = (doc: Doc) => { doc.active = !['Cancelled', 'Rejected', 'Superseded', 'Reversed'].includes(doc.status); };

/** System insert: full compute, numbering, history and audit, without role checks. */
export async function insert(ctx: Ctx, entity: string, data: Doc, opts: { status?: string; no?: string; note?: string } = {}): Promise<Rec> {
  const e = must(entity), now = new Date().toISOString();
  let doc = { ...emptyDoc(e), ...data, _id: data._id ?? newId() } as Rec;
  doc.status = opts.status ?? e.statuses[0];
  for (const f of e.fields) if (f.type === 'table') doc[f.key] = (doc[f.key] ?? []).map((r: Doc) => ({ ...r, id: r.id ?? newId() }));
  await HOOKS[entity]?.beforeSave?.(ctx, doc, null);
  doc = compute(entity, doc) as Rec;
  Object.assign(doc, { no: opts.no ?? (await nextNo(ctx, e.prefix)), rev: doc.rev ?? 0, version: 1, createdAt: now, createdBy: ctx.user.id, createdByName: ctx.user.name, updatedAt: now, updatedByName: ctx.user.name, history: [hist(ctx, 'Created', null, doc.status, opts.note)] });
  activeFlag(doc);
  await c(ctx, entity).insertOne(doc, S(ctx));
  await linkFiles(ctx, e, doc);
  await HOOKS[entity]?.afterCreate?.(ctx, doc);
  await audit(ctx, entity, doc, 'create', opts.note ?? '');
  return doc;
}
const emptyDoc = (e: Entity) => { const d: Doc = {}; for (const f of e.fields) d[f.key] = null; return { ...d, ...structuredClone(defaultsFor(e.fields)) }; };

/** System patch with history; keeps computed values right. */
export async function patch(ctx: Ctx, entity: string, id: string, set: Doc, opts: { status?: string; note?: string; action?: string } = {}): Promise<Rec> {
  const cur = await load(ctx, entity, id);
  const next = compute(entity, { ...cur, ...set, ...(opts.status ? { status: opts.status } : {}) }) as Rec;
  if (opts.status && opts.status !== cur.status) next.history = [...cur.history, hist(ctx, opts.action ?? 'Updated by system', cur.status, opts.status, opts.note)];
  next.version = cur.version + 1; next.updatedAt = new Date().toISOString(); next.updatedByName = ctx.user.name;
  activeFlag(next);
  await c(ctx, entity).replaceOne({ _id: id }, next, S(ctx));
  if (opts.status || opts.note) await audit(ctx, entity, next, opts.action ?? 'update', opts.note ?? `${cur.status} → ${next.status}`);
  return next;
}

/* ------------------------------------------------------------------ files */
const fileIds = (fields: Field[], doc: Doc): string[] => fields.flatMap((f) => (f.type === 'files' ? (doc[f.key] ?? []).map((x: Doc) => x.id) : []));
async function linkFiles(ctx: Ctx, e: Entity, doc: Rec) {
  for (const f of e.fields.filter((x) => x.type === 'files')) {
    const ids = (doc[f.key] ?? []).map((x: Doc) => x.id);
    if (ids.length) await c(ctx, 'files').updateMany({ _id: { $in: ids } }, { $addToSet: { links: { entity: e.key, id: doc._id, field: f.key } } } as any, S(ctx));
  }
}
/** New attachments must have been uploaded by this user, so nobody can attach (and then read) someone else's file. */
async function checkFiles(ctx: Ctx, fields: Field[], value: Doc, prev: Doc | null) {
  const before = new Set(prev ? fileIds(fields, prev) : []);
  const added = fileIds(fields, value).filter((x) => !before.has(x));
  if (!added.length) return;
  const n = await c(ctx, 'files').countDocuments({ _id: { $in: added }, by: ctx.user.id, complete: true }, S(ctx));
  assert(n === new Set(added).size, 'An attachment could not be found. Please upload it again.');
}

/* ------------------------------------------------------------- references */
const flat = (fields: Field[], doc: Doc) => {
  const out: { f: Field; v: any; path: string }[] = [];
  for (const f of fields) {
    if (f.type === 'ref' || f.type === 'refs') out.push({ f, v: doc[f.key], path: f.key });
    if (f.type === 'line') out.push({ f, v: doc[f.key], path: f.key });
    if (f.type === 'table') (doc[f.key] ?? []).forEach((r: Doc, i: number) => { for (const x of f.columns ?? []) if (['ref', 'refs', 'line'].includes(x.type)) out.push({ f: x, v: r[x.key], path: `${f.key}.${i}.${x.key}` }); });
  }
  return out.filter((x) => (Array.isArray(x.v) ? x.v.length : x.v));
};
const eq = (want: string | string[], got: any) => (Array.isArray(want) ? want.includes(got) : got === want);

/** Every reference must exist, satisfy its `where`, and belong to the same client / property / project. */
async function checkRefs(ctx: Ctx, fields: Field[], value: Doc, doc: Doc, prev: Doc | null) {
  const errors: Doc = {}, old = new Set(prev ? flat(fields, prev).flatMap((x) => x.v) : []);
  const need: Record<string, Set<string>> = {};
  const list = flat(fields, value);
  for (const { f, v } of list) if (f.ref) for (const id of [v].flat()) (need[f.ref] ??= new Set()).add(id);
  const got: Record<string, Rec> = {};
  for (const [ent, ids] of Object.entries(need)) for (const r of await find(ctx, ent, { _id: { $in: [...ids] } })) got[`${ent}:${r._id}`] = r;
  const parents: Record<string, Rec | null> = {};
  for (const { f, v, path } of list) {
    if (f.ref) for (const id of [v].flat()) {
      const r = got[`${f.ref}:${id}`];
      if (!r) { errors[path] = `${f.label}: record not found`; continue; }
      if (!old.has(id)) for (const [k, want] of Object.entries(f.where ?? {})) if (!eq(want, r[k])) errors[path] = `${f.label}: ${r.no} cannot be used here (${k}: ${r[k] ?? 'none'})`;
      for (const [k, from] of Object.entries(f.dep ?? {})) if (doc[from] && r[k] !== doc[from]) errors[path] = `${f.label}: ${r.no} belongs to a different ${from === '_id' ? 'record' : from}`;
    }
    if (f.lineOf) {
      const pf = fields.find((x) => x.key === f.lineOf!.field), pid = doc[f.lineOf.field], ent = pf?.ref ?? 'projects';
      if (!pid) { errors[path] = `${f.label}: choose the ${f.lineOf.field} first`; continue; }
      parents[pid] ??= await c(ctx, ent).findOne({ _id: pid }, S(ctx));
      if (!parents[pid]?.[f.lineOf.path]?.some((l: Doc) => l.id === v)) errors[path] = `${f.label} is not part of the selected ${f.lineOf.field}`;
    }
  }
  if (Object.keys(errors).length) bad(Object.values(errors)[0] as string, errors as any);
}

export type RefMap = Record<string, { no: string; label: string; entity: string }>;
const labelOf = (e: Entity, r: Doc) => { const v = r[e.title]; return e.fields.find((f) => f.key === e.title)?.type === 'date' ? fmtDate(v) : String(v ?? r.no ?? ''); };
/** Human labels for every id in `docs`, in as few queries as possible. */
export async function resolveRefs(ctx: Ctx, fields: Field[], docs: Doc[]): Promise<RefMap> {
  const need: Record<string, Set<string>> = {}, lines: Record<string, { path: string; ids: Set<string> }> = {}, out: RefMap = {};
  for (const d of docs) for (const { f, v } of flat(fields, d)) {
    if (f.ref) for (const id of [v].flat()) (need[f.ref] ??= new Set()).add(id);
    if (f.lineOf && d[f.lineOf.field]) { const ent = fields.find((x) => x.key === f.lineOf!.field)?.ref ?? 'projects', k = `${ent}|${f.lineOf.path}`; (lines[k] ??= { path: f.lineOf.path, ids: new Set() }).ids.add(d[f.lineOf.field]); }
  }
  await Promise.all([
    ...Object.entries(need).map(async ([ent, ids]) => {
      const e = ENTITIES[ent];
      for (const r of await c(ctx, ent).find({ _id: { $in: [...ids] } }, { projection: { no: 1, [e.title]: 1 }, ...S(ctx) }).toArray()) out[r._id] = { no: r.no, label: labelOf(e, r), entity: ent };
    }),
    ...Object.entries(lines).map(async ([k, { path, ids }]) => {
      const ent = k.split('|')[0];
      for (const r of await c(ctx, ent).find({ _id: { $in: [...ids] } }, { projection: { [path]: 1 }, ...S(ctx) }).toArray()) for (const l of r[path] ?? []) out[l.id] = { no: l.itemNo ?? l.code ?? '', label: [l.itemNo ?? l.code, l.description ?? l.name].filter(Boolean).join(' · '), entity: '' };
    }),
  ]);
  return out;
}

/* ----------------------------------------------------------------- output */
const META = ['_id', 'no', 'status', 'rev', 'version', 'createdAt', 'updatedAt', 'createdBy', 'createdByName', 'updatedByName', 'approval', 'pendingWith', 'submittedBy', 'revisionOf', 'supersededBy'];
/** Only what this role may see leaves the server. */
export function present(ctx: Ctx, e: Entity, doc: Rec, full = false): Doc {
  const out: Doc = {}, client = ctx.user.role === 'client';
  for (const k of client ? ['_id', 'no', 'status', 'version', 'createdAt', 'updatedAt'] : META) if (doc[k] !== undefined) out[k] = doc[k];
  for (const f of visibleFields(ctx.user.role, e)) {
    if (f.type === 'password') continue;
    const v = doc[f.key];
    out[f.key] = f.type === 'table' && Array.isArray(v) ? v.map((r: Doc) => Object.fromEntries([['id', r.id], ...(f.columns ?? []).map((x) => [x.key, r[x.key]])])) : v;
  }
  // Marker fields used by action visibility rules.
  for (const a of e.actions) for (const k of [a.when, a.unless]) if (k && !(k in out) && !client) out[k] = !!doc[k];
  if (full) out.history = (doc.history ?? []).map((h: Doc) => (client ? { at: h.at, action: h.action, from: h.from, to: h.to, byName: h.role === 'client' ? h.byName : 'Shikha Fixit' } : h));
  return out;
}

/* ------------------------------------------------------------------ reads */
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export interface ListQuery { q?: string; status?: string; filters?: Record<string, string>; from?: string; to?: string; sort?: string; dir?: string; page?: number; limit?: number; pending?: boolean }

export async function buildFilter(ctx: Ctx, e: Entity, qy: ListQuery): Promise<Doc> {
  const and: Doc[] = [await scopeFilter(ctx, e)];
  const vis = visibleFields(ctx.user.role, e), names = new Set(vis.map((f) => f.key));
  if (qy.q?.trim()) {
    const rx = { $regex: esc(qy.q.trim().slice(0, 100)), $options: 'i' };
    and.push({ $or: ['no', ...(e.search ?? [e.title])].filter((k) => k === 'no' || names.has(k)).map((k) => ({ [k]: rx })) });
  }
  if (qy.status) and.push({ status: { $in: qy.status.split(',').slice(0, 30) } });
  for (const [k, v] of Object.entries(qy.filters ?? {})) {
    const f = vis.find((x) => x.key === k);
    if (!f || !v) continue;
    if (f.type === 'bool') and.push(v === 'true' ? { [k]: true } : { [k]: { $ne: true } });
    else if (['ref', 'refs', 'select', 'multi', 'text', 'date', 'month'].includes(f.type)) and.push({ [k]: v === '__none__' ? null : { $in: String(v).split(',').slice(0, 200) } });
  }
  const df = e.dateField && names.has(e.dateField) ? e.dateField : 'createdAt';
  if (qy.from) and.push({ [df]: { $gte: String(qy.from).slice(0, 10) } });
  if (qy.to) and.push({ [df]: { $lte: String(qy.to).slice(0, 10) + (df === 'createdAt' || e.fields.find((f) => f.key === df)?.type === 'datetime' ? 'T23:59:59.999Z' : '') } });
  return { $and: [...and.filter((x) => Object.keys(x).length), {}] };
}
export async function list(ctx: Ctx, e: Entity, qy: ListQuery, tally = false) {
  require_(ctx, e, 'view');
  const filter = await buildFilter(ctx, e, qy);
  const limit = Math.min(Math.max(Number(qy.limit) || 20, 1), 5000), page = Math.max(Number(qy.page) || 1, 1);
  const vis = visibleFields(ctx.user.role, e);
  const key = qy.sort && (['no', 'status', 'createdAt', 'updatedAt'].includes(qy.sort) || vis.some((f) => f.key === qy.sort && f.type !== 'table')) ? qy.sort : 'createdAt';
  const dir = qy.dir === 'asc' ? 1 : -1;
  const [rows, total, byStatus] = await Promise.all([
    c(ctx, e.key).find(filter, { projection: { history: 0 } }).sort({ [key]: dir, _id: dir }).skip((page - 1) * limit).limit(limit).toArray(),
    c(ctx, e.key).countDocuments(filter),
    // Counts per status ignore the chosen status, so every choice shows what it would give.
    tally ? c(ctx, e.key).aggregate([{ $match: await buildFilter(ctx, e, { ...qy, status: undefined }) }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray() : [],
  ]);
  const shown = vis.filter((f) => f.type !== 'table');
  return { rows: rows.map((r) => { const o = present(ctx, e, r); for (const f of vis) if (f.type === 'table') delete o[f.key]; return o; }), total, page, limit, byStatus: Object.fromEntries((byStatus as Doc[]).map((x) => [x._id, x.n])), refs: await resolveRefs(ctx, shown, rows) };
}
export async function getDoc(ctx: Ctx, e: Entity, id: string): Promise<Rec> {
  const d = await c(ctx, e.key).findOne({ $and: [{ _id: String(id) }, await scopeFilter(ctx, e)] }, S(ctx));
  assert(d, `${e.label} not found, or it is outside your access.`, 404);
  return d;
}

/** Which actions this user can run on this record right now. */
export function allowedActions(ctx: Ctx, e: Entity, doc: Rec): Action[] {
  const { role, id } = ctx.user;
  if (role === 'auditor' || !can(role, ctx.settings, e, 'act')) return [];
  const granted = ctx.settings.permissions?.[role]?.[e.key]?.act === true;
  return e.actions.filter((a) => {
    if (a.from !== '*' && !a.from.includes(doc.status)) return false;
    if (a.when && !doc[a.when]) return false;
    if (a.unless && doc[a.unless]) return false;
    if (role === 'super_admin') return true;
    if (a.kind === 'approve' || a.kind === 'return' || a.kind === 'reject') return (doc.pendingWith ?? []).includes(role) && doc.submittedBy !== id;
    if (role === 'client') return !!a.portal;
    if (a.roles) return a.roles.includes(role) || granted;
    return can(role, ctx.settings, e, 'edit') || (e.noEdit && can(role, ctx.settings, e, 'create')) || granted || ownTask(e, doc, id);
  });
}
/** The assigned owner may progress their own task, issue, NCR or corrective action. */
const ownTask = (e: Entity, doc: Doc, id: string) => ['tasks', 'issues', 'ncrs', 'correctiveActions', 'followUps'].includes(e.key) && doc.owner === id;
export const canEdit = (ctx: Ctx, e: Entity, doc: Rec) => can(ctx.user.role, ctx.settings, e, 'edit') && !e.noEdit && (e.editable ?? [e.statuses[0], 'Returned']).includes(doc.status);

export async function detail(ctx: Ctx, e: Entity, id: string) {
  require_(ctx, e, 'view');
  const doc = await getDoc(ctx, e, id), role = ctx.user.role;
  const actions = allowedActions(ctx, e, doc).map((a) => ({ ...a, fields: a.fields ? stripColumns(role, e, a.fields) : undefined }));
  const shown = present(ctx, e, doc, true);
  return { doc: shown, refs: await resolveRefs(ctx, visibleFields(role, e), [shown]), actions, canEdit: canEdit(ctx, e, doc) };
}

/** Everything linked to a record, limited to what the user may see. */
export async function related(ctx: Ctx, e: Entity, id: string) {
  require_(ctx, e, 'view');
  await getDoc(ctx, e, id);
  const groups = await Promise.all((BACKREFS[e.key] ?? []).filter((b) => can(ctx.user.role, ctx.settings, b.entity, 'view') && fieldVisible(ctx.user.role, b.entity, b.field)).map(async ({ entity, field }) => {
    const filter = { $and: [{ [field.key]: id }, await scopeFilter(ctx, entity)] };
    const [rows, count] = await Promise.all([c(ctx, entity.key).find(filter, { projection: { history: 0 } }).sort({ createdAt: -1 }).limit(8).toArray(), c(ctx, entity.key).countDocuments(filter)]);
    const shown = rows.map((r) => present(ctx, entity, r));
    return { entity: entity.key, field: field.key, label: entity.plural, fieldLabel: field.label, count, canCreate: can(ctx.user.role, ctx.settings, entity, 'create') && !field.readOnly, rows: shown.map((r) => ({ _id: r._id, no: r.no, status: r.status, title: labelOf(entity, r), date: entity.dateField ? r[entity.dateField] ?? null : r.createdAt })) };
  }));
  return groups.filter((g) => g.count > 0 || g.canCreate);
}

/* ----------------------------------------------------------------- writes */
/** Fields the user can write: visible, not system-set. */
const writable = (ctx: Ctx, e: Entity, creating: boolean) => {
  const vis = visibleFields(ctx.user.role, e);
  if (ctx.user.role === 'client') return vis.filter((f) => creating && e.portal?.create?.includes(f.key));
  return vis;
};
/** Bring back columns the user cannot see or edit, matched by row id. */
function mergeTables(fields: Field[], value: Doc, prev: Doc | null) {
  for (const f of fields) if (f.type === 'table' && value[f.key]) {
    const old = new Map((prev?.[f.key] ?? []).map((r: Doc) => [r.id, r]));
    value[f.key] = value[f.key].map((r: Doc) => ({ ...((old.get(r.id) as Doc) ?? {}), ...r }));
  }
}
async function deriveClient(ctx: Ctx, e: Entity, d: Doc) {
  if (!e.fields.some((f) => f.key === 'client')) return;
  for (const [k, ent] of [['project', 'projects'], ['property', 'properties']] as const) {
    if (!d[k] || !e.fields.some((f) => f.key === k)) continue;
    const r = await c(ctx, ent).findOne({ _id: String(d[k]) }, { projection: { client: 1, no: 1 }, ...S(ctx) });
    if (!r) continue;
    if (!d.client) d.client = r.client;
    else if (r.client && d.client !== r.client) bad(`${k === 'project' ? 'Project' : 'Property'} ${r.no} belongs to a different client.`, { [k]: 'Belongs to a different client' });
  }
}

export async function create(ctx0: Ctx, entity: string, input: Doc, reqId?: string): Promise<Rec> {
  const e = must(entity);
  require_(ctx0, e, 'create');
  if (reqId) { const dup = await c(ctx0, entity).findOne({ reqId, createdBy: ctx0.user.id }); if (dup) return dup; } // offline retry: already saved
  const run = () => withTx(async (session) => {
    const ctx = { ...ctx0, session, scope: {} }, { user } = ctx;
    const fields = writable(ctx, e, true), raw: Doc = { ...defaultsFor(fields), ...Object.fromEntries(Object.entries(input ?? {}).filter(([, v]) => v !== undefined)) };
    if (e.self) { if (!e.self.except.includes(user.role)) raw.employee = user.employee; raw.employee ||= user.employee; assert(raw.employee, 'Your login is not linked to an employee record yet. Ask the administrator to link it in Users.'); }
    if (e.owner && user.role === 'bd' && !raw[e.owner]) raw[e.owner] = user.id;
    if (user.role !== 'client') await deriveClient(ctx, e, raw);
    const { value, errors } = validate(fields, raw, { masters: masters(ctx) });
    if (Object.keys(errors).length) throw new AppError(422, Object.values(errors)[0], errors);
    let doc = { ...emptyDoc(e), ...value, _id: newId() } as Rec;
    if (user.role === 'client') doc.client = user.client;
    if (e.key === 'expenses') doc.claimedBy = user.id;
    doc.status = e.statuses[0];
    await checkFiles(ctx, fields, value, null);
    await checkRefs(ctx, fields, value, doc, null);
    await HOOKS[entity]?.beforeSave?.(ctx, doc, null);
    doc = compute(entity, doc) as Rec;
    const now = new Date().toISOString();
    Object.assign(doc, { no: await nextNo(ctx, e.prefix), rev: 0, version: 1, createdAt: now, createdBy: user.id, createdByName: user.name, updatedAt: now, updatedByName: user.name, history: [hist(ctx, 'Created', null, doc.status)], ...(reqId ? { reqId } : {}) });
    activeFlag(doc);
    await c(ctx, entity).insertOne(doc, S(ctx));
    await ensureInScope(ctx, e, doc);
    await linkFiles(ctx, e, doc);
    await HOOKS[entity]?.afterCreate?.(ctx, doc);
    await notify(ctx, { users: [doc.owner, doc.inspector, doc.technician, doc.assignedTo], title: `${e.label} ${doc.no} is assigned to you`, body: labelOf(e, doc), entity, docId: doc._id });
    await audit(ctx, entity, doc, 'create');
    return doc;
  });
  try { return await run(); } catch (err: any) {
    if (err?.code === 11000 && reqId && err.keyPattern?.reqId) return (await c(ctx0, entity).findOne({ reqId }))!;
    throw err;
  }
}
/** A user can never save a record into a project, store, client or property outside their own scope. */
async function ensureInScope(ctx: Ctx, e: Entity, doc: Rec) {
  const f = await scopeFilter({ ...ctx, scope: {} }, e.portal?.where && ctx.user.role === 'client' ? { ...e, portal: { ...e.portal, where: undefined } } : e);
  assert(await c(ctx, e.key).findOne({ $and: [{ _id: doc._id }, f] }, { projection: { _id: 1 }, ...S(ctx) }), 'You can only save records for projects, stores, clients or people assigned to you.', 403);
}

const show = (v: any) => (v === null || v === undefined ? '' : typeof v === 'object' ? `${Array.isArray(v) ? v.length + ' row(s)' : 'updated'}` : String(v).slice(0, 200));
const diff = (fields: Field[], a: Doc, b: Doc) => fields.filter((f) => f.type !== 'password' && JSON.stringify(a[f.key] ?? null) !== JSON.stringify(b[f.key] ?? null)).map((f) => ({ field: f.label, from: show(a[f.key]), to: show(b[f.key]) }));

async function save(ctx: Ctx, entity: string, doc: Rec, version: number) {
  doc.version = version + 1; doc.updatedAt = new Date().toISOString(); doc.updatedByName = ctx.user.name;
  activeFlag(doc);
  const r = await c(ctx, entity).replaceOne({ _id: doc._id, version }, doc, S(ctx));
  assert(r.matchedCount, 'Someone else changed this record while you were working. Reload it and try again.', 409);
}

export async function update(ctx0: Ctx, entity: string, id: string, input: Doc, version: number): Promise<Rec> {
  const e = must(entity);
  require_(ctx0, e, 'edit');
  return withTx(async (session) => {
    const ctx = { ...ctx0, session, scope: {} };
    const prev = await getDoc(ctx, e, id);
    assert(canEdit(ctx, e, prev), `${prev.no} is ${prev.status} and locked. Use a revision, correction or cancellation so the history is kept.`, 409);
    assert(prev.version === Number(version), 'Someone else changed this record while you were editing. Reload it and try again.', 409);
    const fields = writable(ctx, e, false), raw = { ...input };
    if (e.self && !e.self.except.includes(ctx.user.role)) raw.employee = prev.employee;
    if ('client' in raw || 'project' in raw || 'property' in raw) { const m = { ...prev, ...raw }; await deriveClient(ctx, e, m); if (e.fields.find((f) => f.key === 'client' && !f.readOnly)) raw.client = m.client; }
    const { value, errors } = validate(fields, raw, { masters: masters(ctx), partial: true });
    for (const f of fields) if (f.required && !f.readOnly && !(f.key in raw) && (prev[f.key] === null || prev[f.key] === undefined)) errors[f.key] = `${f.label} is required`;
    if (Object.keys(errors).length) throw new AppError(422, Object.values(errors)[0], errors);
    mergeTables(e.fields, value, prev);
    let doc = { ...prev, ...value } as Rec;
    if (e.self && !doc.employee) doc.employee = prev.employee;
    await checkFiles(ctx, fields, value, prev);
    await checkRefs(ctx, fields, value, doc, prev);
    await HOOKS[entity]?.beforeSave?.(ctx, doc, prev);
    doc = compute(entity, doc) as Rec;
    const changes = diff(e.fields, prev, doc);
    if (changes.length) doc.history = [...prev.history, { ...hist(ctx, 'Edited', prev.status, prev.status), remarks: changes.map((x) => x.field).join(', ').slice(0, 300) }];
    await save(ctx, entity, doc, prev.version);
    await ensureInScope(ctx, e, doc);
    await linkFiles(ctx, e, doc);
    await HOOKS[entity]?.afterUpdate?.(ctx, doc, prev);
    await audit(ctx, entity, doc, 'update', '', changes);
    return doc;
  });
}

/* --------------------------------------------------------------- workflow */
async function approvalSteps(ctx: Ctx, e: Entity, doc: Rec): Promise<ApprovalStep[]> {
  const amount = e.approval!.amount ? Number(doc[e.approval!.amount]) || 0 : 0;
  const rules = await c(ctx, 'approvalRules').find({ entity: e.key, status: 'Active' }, S(ctx)).sort({ stepNo: 1, createdAt: 1 }).toArray();
  const hit = rules.filter((r) => (r.minAmount ?? 0) <= amount && (r.maxAmount == null || amount <= r.maxAmount));
  return staffed(ctx, hit.length ? hit.map((r) => ({ label: r.name, roles: r.roles })) : e.approval!.steps, e, e.key === 'projects' ? doc._id : doc.project);
}
/** Nobody may approve their own record. Where the submitter is the only person who could decide a step, a director decides it instead, so work never gets stuck. */
async function staffed(ctx: Ctx, steps: ApprovalStep[], e: Entity, project?: string | null): Promise<ApprovalStep[]> {
  const users = await c(ctx, 'users').find({ role: { $in: [...new Set([...steps.flatMap((s) => s.roles), 'director' as Role])] }, status: 'Active', _id: { $ne: ctx.user.id } }, { projection: { role: 1 }, ...S(ctx) }).toArray();
  const p = project ? await c(ctx, 'projects').findOne({ _id: project }, { projection: { manager: 1, team: 1 }, ...S(ctx) }) : null;
  const has = (r: Role) => users.some((u) => u.role === r && (!projectScoped(r) || !byProject(e) || !!p && (p.manager === u._id || p.team?.includes(u._id))));
  return steps.map((s) => (s.roles.some(has) || !has('director') ? s : { label: `${s.label} (by director)`, roles: ['director'] }));
}

export async function act(ctx0: Ctx, entity: string, id: string, key: string, body: { remarks?: string; input?: Doc; version?: number; reqId?: string }) {
  const e = must(entity);
  require_(ctx0, e, 'view');
  return withTx(async (session) => {
    const ctx: Ctx = { ...ctx0, session, scope: {} };
    const prev = await getDoc(ctx, e, id);
    if (body.reqId && prev.actionReqs?.includes(body.reqId)) return { doc: prev, message: 'Already saved' }; // offline retry
    const a = e.actions.find((x) => x.key === key) ?? bad('Unknown action');
    assert(a.from === '*' || a.from.includes(prev.status), `“${a.label}” is not possible while ${prev.no} is ${prev.status}.`, 409);
    assert(allowedActions(ctx, e, prev).some((x) => x.key === key), prev.submittedBy === ctx.user.id && a.kind === 'approve' ? 'You submitted this record, so another authorised person has to approve it.' : `You are not authorised to “${a.label}” on ${prev.no}.`, 403);
    if (body.version !== undefined) assert(prev.version === Number(body.version), 'This record has changed since you opened it. Reload it and try again.', 409);
    const remarks = String(body.remarks ?? '').trim().slice(0, 2000);
    if (a.remarks === 'required' && !remarks) throw new AppError(422, 'Remarks are required', { remarks: 'Remarks are required' });

    const aFields = stripColumns(ctx.user.role, e, a.fields ?? []);
    const { value: input, errors } = validate(aFields, body.input ?? {}, { masters: masters(ctx) });
    if (Object.keys(errors).length) throw new AppError(422, Object.values(errors)[0], errors);
    mergeTables(aFields, input, prev);
    await checkFiles(ctx, aFields, input, prev);
    await checkRefs(ctx, aFields, input, { ...prev, ...(a.transient ? {} : input), ...(a.transient && input.client ? { client: input.client } : {}) }, a.transient ? null : prev);

    let doc = structuredClone(prev), to = a.to ?? prev.status, label = a.label, final = true;
    if (!a.transient) for (const f of aFields) if (e.fields.some((x) => x.key === f.key) && f.key in input) doc[f.key] = input[f.key];
    const now = new Date().toISOString();
    if (body.reqId) doc.actionReqs = [...(doc.actionReqs ?? []), body.reqId].slice(-30);

    if (a.kind === 'submit' || (prev.status === e.statuses[0] && ['post', 'send', 'record'].includes(key))) assertComplete(e, doc);
    if (a.kind === 'submit') {
      const steps = await approvalSteps(ctx, e, doc);
      doc.approval = { steps: steps.map((s) => ({ ...s, decision: null })), idx: 0 };
      doc.pendingWith = steps[0].roles; doc.submittedBy = ctx.user.id; doc.submittedAt = now;
    }
    if (a.kind === 'approve' || a.kind === 'return' || a.kind === 'reject') {
      const ap = doc.approval, cur = ap.steps[ap.idx];
      Object.assign(cur, { decision: a.kind === 'approve' ? 'Approved' : a.kind === 'return' ? 'Returned' : 'Rejected', by: ctx.user.id, byName: ctx.user.name, at: now, remarks });
      label = `${a.label} – ${cur.label}`;
      if (a.kind === 'approve' && ap.idx < ap.steps.length - 1) { ap.idx++; doc.pendingWith = ap.steps[ap.idx].roles; to = e.approval!.pending; final = false; }
      else doc.pendingWith = [];
    }
    if (to === 'Cancelled') doc.pendingWith = [];

    let result: Doc = {};
    if (a.kind === 'revise') result = await makeRevision(ctx, e, doc, remarks);
    else if (final) result = (await HOOKS[entity]?.actions?.[key]?.(ctx, doc, input, remarks)) ?? {};
    if (a.kind === 'approve' && final && doc.revisionOf) await patch(ctx, entity, doc.revisionOf, { supersededBy: doc._id }, { status: 'Superseded', action: 'Superseded', note: `Replaced by ${doc.no}` });

    doc = compute(entity, doc) as Rec;
    doc.status = result.status ?? to;
    doc.history = [...(prev.history ?? []), hist(ctx, label, prev.status, doc.status, remarks)];
    await save(ctx, entity, doc, prev.version);
    if (aFields.some((f) => f.type === 'files')) await linkFiles(ctx, e, doc);
    await audit(ctx, entity, doc, key, [`${prev.status} → ${doc.status}`, remarks].filter(Boolean).join(' · '), diff(e.fields, prev, doc));

    const title = labelOf(e, doc), link = { entity, docId: doc._id };
    // The earlier request is settled, so it must not stay in anyone's unread list.
    if (['approve', 'reject', 'return', 'cancel'].includes(a.kind ?? '')) await c(ctx, 'notifications').updateMany({ entity: e.key, docId: doc._id, ask: true, read: false }, { $set: { read: true } }, S(ctx));
    if (doc.pendingWith?.length && ['submit', 'approve'].includes(a.kind ?? '')) await notify(ctx, { roles: doc.pendingWith, project: e.key === 'projects' ? doc._id : doc.project, title: `${e.label} ${doc.no} needs your approval`, ask: true, body: title, ...link });
    if (['return', 'reject'].includes(a.kind ?? '') || (a.kind === 'approve' && final)) await notify(ctx, { users: [doc.createdBy, doc.submittedBy], title: `${e.label} ${doc.no} was ${a.kind === 'approve' ? 'approved' : a.kind === 'return' ? 'returned for correction' : 'rejected'}`, body: remarks || title, level: a.kind === 'approve' ? 'info' : 'warning', ...link });
    return { doc, redirect: result.redirect as string | undefined, message: result.message as string | undefined };
  });
}

/** Records created by the system can start incomplete; they must be complete before they move on. */
function assertComplete(e: Entity, doc: Doc) {
  const none = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  const missing = e.fields.filter((f) => f.required && !f.readOnly && f.type !== 'password' && none(doc[f.key])).map((f) => f.label);
  for (const f of e.fields) if (f.type === 'table') (doc[f.key] ?? []).forEach((r: Doc, i: number) => { for (const x of f.columns ?? []) if (x.required && !x.readOnly && none(r[x.key])) missing.push(`${f.label} row ${i + 1}: ${x.label}`); });
  assert(!missing.length, `Complete these fields first: ${missing.slice(0, 8).join(', ')}.`);
}

async function makeRevision(ctx: Ctx, e: Entity, doc: Rec, remarks: string) {
  const open = await c(ctx, e.key).findOne({ revisionOf: doc._id, status: { $nin: ['Rejected', 'Cancelled', 'Superseded'] } }, S(ctx));
  assert(!open, `Revision ${open?.no} is already in progress.`, 409);
  if (e.key === 'purchaseOrders') assert(!(doc.lines ?? []).some((l: Doc) => l.receivedQty > 0), 'Goods were already received on this order, so it cannot be revised.');
  const data: Doc = {};
  for (const f of e.fields) data[f.key] = doc[f.key];
  const base = String(doc.no).replace(/-R\d+$/, '');
  const count = await c(ctx, e.key).countDocuments({ no: { $regex: `^${base}-R\\d+$` } }, S(ctx));
  const n = await insert(ctx, e.key, { ...data, rev: count + 1, revisionOf: doc._id }, { no: `${base}-R${count + 1}`, note: `Revision of ${doc.no}: ${remarks}` });
  return { redirect: `/e/${e.key}/${n._id}/edit`, message: `Revision ${n.no} created` };
}
