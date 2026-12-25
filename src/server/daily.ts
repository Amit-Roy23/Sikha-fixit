import { addDays, addMonths, today } from '@/lib/format';
import { withTx } from './db';
import { c, systemCtx, type Ctx } from './ctx';
import { act, load, notify, patch } from './engine';
import { billNext } from './handlers/maintenance';

/** Claims a job so that parallel requests and serverless instances run it once. */
async function claim(ctx: Ctx, id: string, stamp: string) {
  try { const r = await c(ctx, 'settings').updateOne({ _id: id, stamp: { $ne: stamp } }, { $set: { stamp, at: new Date().toISOString() } }, { upsert: true }); return r.modifiedCount + r.upsertedCount > 0; }
  catch (e: any) { if (e.code === 11000) return false; throw e; }
}
const quiet = async (label: string, fn: () => Promise<unknown>) => { try { await fn(); } catch (e) { console.error(`[daily] ${label}`, e instanceof Error ? e.message : e); } };

export async function slaWatch() {
  const ctx = await systemCtx(), now = new Date().toISOString();
  if (!(await claim(ctx, 'job:sla', String(Math.floor(Date.now() / 6e5))))) return;
  for (const t of await c(ctx, 'tickets').find({ status: { $in: ['New', 'Validated', 'Assigned', 'In Progress', 'Reopened'] }, resolutionDue: { $lt: now } }).limit(200).toArray())
    await quiet(t.no, () => notify(ctx, { roles: ['amc', 'director'], users: [t.technician], level: 'critical', title: `SLA breached: ${t.no}`, body: t.title, entity: 'tickets', docId: t._id, dedupe: `sla:${t._id}:${t.resolutionDue}` }));
  for (const t of await c(ctx, 'tickets').find({ status: 'New', respondedAt: null, responseDue: { $lt: now } }).limit(200).toArray())
    await quiet(t.no, () => notify(ctx, { roles: ['amc'], level: 'warning', title: `Response overdue: ${t.no}`, body: t.title, entity: 'tickets', docId: t._id, dedupe: `resp:${t._id}` }));
}

/** Idempotent daily automation. Started by Vercel Cron and, as a fallback, by the first visit of the day. */
export async function runDaily(force = false) {
  const ctx = await systemCtx(), t = today(), M = ctx.settings.maintenance;
  if (!(await claim(ctx, 'job:daily', force ? new Date().toISOString() : t))) return { ran: false };
  const week = Math.floor(Date.parse(t) / 6048e5), soon = addDays(t, M.documentAlertDays), out = { workOrders: 0, invoices: 0, alerts: 0 };
  const each = async (entity: string, filter: object, fn: (d: any) => Promise<unknown>) => { for (const d of await c(ctx, entity).find(filter).limit(300).toArray()) await quiet(`${entity} ${d.no}`, () => fn(d)); };
  const alert = (n: Parameters<typeof notify>[1]) => { out.alerts++; return notify(ctx, n); };

  // 1. Contracts that ended.
  await each('amcs', { status: 'Active', endDate: { $lt: t } }, async (d) => { const n = d.renewedBy ? await c(ctx, 'amcs').findOne({ _id: d.renewedBy }) : null; await patch(ctx, 'amcs', d._id, {}, { status: n?.status === 'Active' ? 'Renewed' : 'Expired', action: 'Contract period ended' }); });
  await each('agreements', { status: 'Active', endDate: { $lt: t } }, (d) => patch(ctx, 'agreements', d._id, {}, { status: 'Expired', action: 'Agreement period ended' }));
  // 2. Preventive work orders ahead of the due date.
  await each('pmSchedules', { status: 'Planned', dueDate: { $gte: addDays(t, -30), $lte: addDays(t, M.pmLeadDays) } }, async (d) => {
    const k = d.amc ? await load(ctx, 'amcs', d.amc) : await load(ctx, 'agreements', d.agreement);
    if (k.status === 'Active') { await act(ctx, 'pmSchedules', d._id, 'createWo', {}); out.workOrders++; }
  });
  await each('pmSchedules', { status: 'Planned', dueDate: { $lt: t } }, (d) => patch(ctx, 'pmSchedules', d._id, {}, { status: 'Missed', action: 'Visit missed' }));
  // 3. Periodic bills that are due.
  for (const kind of ['amcs', 'agreements'] as const) await each(kind, { status: 'Active', billing: { $elemMatch: { dueDate: { $lte: t }, invoice: null } } }, (d) => withTx(async (session) => {
    const x = { ...ctx, session }, doc = await load(x, kind, d._id);
    for (let inv = await billNext(x, kind, doc, t); inv; inv = await billNext(x, kind, doc, t)) { out.invoices++; await notify(x, { roles: ['accounts'], title: `Periodic invoice drafted: ${inv.no}`, body: inv.subject, entity: 'invoices', docId: inv._id }); }
    await patch(x, kind, d._id, { billing: doc.billing }, { note: 'Periodic billing' });
  }));
  // 4. Renewals, expiries and deadlines.
  await each('amcs', { status: 'Active', renewedBy: null, endDate: { $lte: addDays(t, M.renewalAlertDays) } }, (d) => alert({ roles: ['bd', 'amc', 'director'], users: [d.coordinator], level: 'warning', title: `AMC renewal due: ${d.no}`, body: `${d.title} ends ${d.endDate}`, entity: 'amcs', docId: d._id, dedupe: `renew:${d._id}:${Math.floor(week / 2)}` }));
  await each('documents', { status: 'Approved', validUntil: { $lte: soon, $gte: addDays(t, -30) } }, (d) => alert({ users: [d.createdBy], roles: d.project ? ['pm'] : ['director'], project: d.project, level: 'warning', title: `Document validity: ${d.title}`, body: `Valid until ${d.validUntil}`, entity: 'documents', docId: d._id, dedupe: `doc:${d._id}:${week}` }));
  await each('vendors', { status: 'Approved', docs: { $elemMatch: { validUntil: { $ne: null, $lte: soon } } } }, (d) => alert({ roles: ['purchase'], level: 'warning', title: `Vendor document expiring: ${d.name}`, entity: 'vendors', docId: d._id, dedupe: `ven:${d._id}:${week}` }));
  await each('equipment', { status: { $ne: 'Retired' }, $or: [...['nextServiceDue', 'calibrationDue', 'insuranceUntil'].map((k) => ({ [k]: { $ne: null, $lte: soon } })), { certificates: { $elemMatch: { validUntil: { $ne: null, $lte: soon } } } }] }, (d) => alert({ roles: ['purchase', 'store'], level: 'warning', title: `Equipment service / validity due: ${d.name}`, entity: 'equipment', docId: d._id, dedupe: `eqp:${d._id}:${week}` }));
  await each('tenders', { status: { $in: ['Identified', 'Preparing', 'Submitted', 'Returned', 'Approved'] }, deadline: { $lte: addDays(t, 3) + 'T23:59:59.999Z' } }, (d) => alert({ users: [d.owner], roles: ['estimator'], level: 'critical', title: `Tender deadline near: ${d.no}`, body: d.title, entity: 'tenders', docId: d._id, dedupe: `tnd:${d._id}:${t}` }));
  await each('permits', { status: 'Active', validTo: { $lt: new Date().toISOString() } }, (d) => alert({ users: [d.createdBy], roles: ['pm'], project: d.project, level: 'critical', title: `Permit expired but not closed: ${d.no}`, body: d.permitType, entity: 'permits', docId: d._id, dedupe: `ptw:${d._id}:${t}` }));
  // 5. Overdue work.
  const overdue: [string, object, string][] = [
    ['followUps', { status: 'Planned', dueDate: { $lte: t } }, 'dueDate'], ['tasks', { status: { $in: ['Not Started', 'In Progress'] }, kind: { $ne: 'Work Package' }, plannedFinish: { $lt: t } }, 'plannedFinish'], ['issues', { status: { $in: ['Open', 'In Progress'] }, dueDate: { $lt: t } }, 'dueDate'],
    ['ncrs', { status: 'Open', dueDate: { $lt: t } }, 'dueDate'], ['correctiveActions', { status: 'Open', dueDate: { $lt: t } }, 'dueDate'],
  ];
  for (const [e, f, k] of overdue) await each(e, f, (d) => alert({ users: [d.owner], level: 'warning', title: `${e === 'followUps' ? 'Follow-up due' : 'Overdue'}: ${d.no}`, body: `${d.title ?? d.action} (${d[k]})`, entity: e, docId: d._id, dedupe: `od:${d._id}:${e === 'followUps' ? t : week}` }));
  await each('leads', { status: { $in: ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation'] }, followUpDate: { $lte: t } }, (d) => alert({ users: [d.owner ?? d.createdBy], title: `Lead follow-up due: ${d.clientName}`, body: d.nextAction ?? '', entity: 'leads', docId: d._id, dedupe: `lead:${d._id}:${t}` }));
  await each('invoices', { status: { $in: ['Posted', 'Partially Paid'] }, dueDate: { $lt: t } }, (d) => alert({ roles: ['accounts'], level: 'warning', title: `Invoice overdue: ${d.no}`, body: `₹${d.balance} since ${d.dueDate}`, entity: 'invoices', docId: d._id, dedupe: `inv:${d._id}:${week}` }));
  await quiet('reorder', async () => {
    const low = await lowStock(ctx); if (low.length) await alert({ roles: ['purchase', 'store'], level: 'warning', title: `${low.length} item(s) below reorder level`, body: low.slice(0, 5).map((x) => x.name).join(', '), dedupe: `low:${t}` });
  });
  return { ran: true, ...out };
}
export async function lowStock(ctx: Ctx) {
  const [items, bal] = await Promise.all([c(ctx, 'items').find({ status: 'Active', reorderLevel: { $gt: 0 } }).toArray(), c(ctx, 'stockBalances').aggregate([{ $group: { _id: '$item', q: { $sum: '$qty' } } }]).toArray()]);
  const m = new Map(bal.map((b) => [b._id as unknown as string, b.q]));
  return items.filter((i) => (m.get(i._id) ?? 0) <= i.reorderLevel).map((i) => ({ _id: i._id, no: i.no, name: i.name, unit: i.unit, qty: m.get(i._id) ?? 0, reorderLevel: i.reorderLevel }));
}
void addMonths;
