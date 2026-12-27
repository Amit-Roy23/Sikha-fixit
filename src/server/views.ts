import { after } from 'next/server';
import type { Doc, Entity } from '@/config/types';
import { ENTITY_LIST, getEntity } from '@/config';
import { ACCOUNTS } from '@/config/accounts';
import { R, ROLE_KEYS, type Role } from '@/config/roles';
import { addDays, addMonths, daysBetween, fmtDate, nowTime, r2, r3, sum, today } from '@/lib/format';
import { rowId } from '@/lib/validate';
import { newId, withTx } from './db';
import { c, S, type Ctx, type Rec } from './ctx';
import { assert, AppError } from './errors';
import { audit, getDoc, insert, load, must, myProjects, present, projectScoped, resolveRefs, scopeFilter } from './engine';
import { basePermission, can, overridable, type Verb } from './perm';
import { amcPerformance, costSheets, journalScope } from './reports';
import { dayStatus, workedHours } from './handlers/ops';
import { lowStock, runDaily, slaWatch } from './daily';

const need = (ctx: Ctx, roles: string) => assert(ctx.user.role === 'super_admin' || R(roles).includes(ctx.user.role), 'Your role does not have access to this screen.', 403);
const see = (ctx: Ctx, k: string) => can(ctx.user.role, ctx.settings, must(k), 'view');
const scoped = async (ctx: Ctx, k: string, f: Doc) => ({ $and: [f, await scopeFilter(ctx, must(k))] });
const count = async (ctx: Ctx, k: string, f: Doc) => c(ctx, k).countDocuments(await scoped(ctx, k, f));
const total = async (ctx: Ctx, k: string, f: Doc, field: string) => r2((await c(ctx, k).aggregate([{ $match: await scoped(ctx, k, f) }, { $group: { _id: null, v: { $sum: `$${field}` } } }]).toArray())[0]?.v ?? 0);
const titleOf = (e: Entity, d: Doc) => { const f = e.fields.find((x) => x.key === e.title); return f?.type === 'date' ? `${e.label}, ${fmtDate(d[e.title])}` : String(d[e.title] ?? d.no); };
type Get = (ctx: Ctx, q: Record<string, string>) => Promise<unknown>;
type Post = (ctx: Ctx, b: Doc) => Promise<unknown>;

/* -------------------------------------------------------------- dashboard */
const OPEN_T = ['New', 'Validated', 'Assigned', 'In Progress', 'Resolved', 'Awaiting Client', 'Reopened'];
async function dashboard(ctx: Ctx, q: Record<string, string>) {
  const { role } = ctx.user, t = today(), now = new Date().toISOString();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '') ? q.from : addMonths(t.slice(0, 8) + '01', -5), to = /^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '') ? q.to : t;
  const project = /^[\da-f]{24}$/.test(q.project ?? '') ? q.project : '', pj = project ? { project } : {};
  const kpis: Doc[] = [];
  const add = async (roles: string, k: Doc & { v: () => Promise<number> }) => { if (role === 'super_admin' || R(roles).includes(role)) { const { v, ...x } = k; kpis.push({ ...x, value: await v() }); } };
  const L = (e: string, q2: string) => `/e/${e}?${q2}${project && getEntity(e)?.fields.some((f) => f.key === 'project') ? `&f.project=${project}` : ''}`;
  const jobs = [
    add('director pm site estimator accounts auditor', { key: 'projects', label: 'Running projects', href: '/e/projects?status=Mobilisation,Active,On Hold', v: () => count(ctx, 'projects', { status: { $in: ['Mobilisation', 'Active', 'On Hold'] }, ...(project ? { _id: project } : {}) }) }),
    add('director accounts auditor', { key: 'receivable', label: 'Receivable', format: 'money', href: L('invoices', 'status=Posted,Partially Paid'), v: () => total(ctx, 'invoices', { status: { $in: ['Posted', 'Partially Paid'] }, ...pj }, 'balance') }),
    add('director accounts auditor', { key: 'overdueInv', label: 'Overdue receivable', format: 'money', tone: 'warn', href: `${L('invoices', 'status=Posted,Partially Paid')}&to=${addDays(t, -1)}`, v: () => total(ctx, 'invoices', { status: { $in: ['Posted', 'Partially Paid'] }, dueDate: { $lt: t }, ...pj }, 'balance') }),
    add('director accounts auditor', { key: 'payable', label: 'Payable to vendors', format: 'money', href: L('vendorBills', 'status=Approved,Partially Paid'), v: async () => r2((await total(ctx, 'vendorBills', { status: { $in: ['Approved', 'Partially Paid'] }, ...pj }, 'balance')) + (await total(ctx, 'subBills', { status: { $in: ['Approved', 'Partially Paid'] }, ...pj }, 'balance'))) }),
    add('director bd auditor', { key: 'pipeline', label: 'Open pipeline', format: 'money', href: '/e/leads?status=New,Contacted,Qualified,Proposal,Negotiation', v: () => total(ctx, 'leads', { status: { $in: ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation'] } }, 'expectedValue') }),
    add('bd', { key: 'followups', label: 'Follow-ups due', tone: 'warn', href: `/e/followUps?status=Planned&to=${t}`, v: () => count(ctx, 'followUps', { status: 'Planned', dueDate: { $lte: t } }) }),
    add('bd estimator director', { key: 'tenders', label: 'Live tenders', href: '/e/tenders?status=Identified,Preparing,Submitted,Returned,Approved', v: () => count(ctx, 'tenders', { status: { $in: ['Identified', 'Preparing', 'Submitted', 'Returned', 'Approved'] } }) }),
    add('estimator', { key: 'mb', label: 'Measurements to verify', tone: 'warn', href: L('measurements', 'status=Submitted'), v: () => count(ctx, 'measurements', { status: 'Submitted', ...pj }) }),
    add('pm site', { key: 'dprPending', label: 'DPRs awaiting review', tone: 'warn', href: L('dprs', 'status=Submitted'), v: () => count(ctx, 'dprs', { status: 'Submitted', ...pj }) }),
    add('pm site estimator director', { key: 'late', label: 'Overdue activities', tone: 'warn', href: `${L('tasks', 'status=Not Started,In Progress')}&to=${addDays(t, -1)}`, v: () => count(ctx, 'tasks', { status: { $in: ['Not Started', 'In Progress'] }, plannedFinish: { $lt: t }, ...pj }) }),
    add('pm site director', { key: 'ncr', label: 'Open NCRs', tone: 'warn', href: L('ncrs', 'status=Open,Rectified'), v: () => count(ctx, 'ncrs', { status: { $in: ['Open', 'Rectified'] }, ...pj }) }),
    add('director amc bd auditor', { key: 'tickets', label: 'Open complaints', href: `/e/tickets?status=${OPEN_T.join(',')}`, v: () => count(ctx, 'tickets', { status: { $in: OPEN_T } }) }),
    add('director amc', { key: 'sla', label: 'SLA breached', tone: 'bad', href: `/e/tickets?status=New,Validated,Assigned,In Progress,Reopened&sort=resolutionDue&dir=asc`, v: () => count(ctx, 'tickets', { status: { $in: ['New', 'Validated', 'Assigned', 'In Progress', 'Reopened'] }, resolutionDue: { $lt: now } }) }),
    add('director amc bd auditor', { key: 'amcs', label: 'Active AMCs', href: '/e/amcs?status=Active', v: () => count(ctx, 'amcs', { status: 'Active' }) }),
    add('amc', { key: 'pmdue', label: 'PM visits next 7 days', href: `/e/pmSchedules?status=Planned,Work Order Created&to=${addDays(t, 7)}`, v: () => count(ctx, 'pmSchedules', { status: { $in: ['Planned', 'Work Order Created'] }, dueDate: { $lte: addDays(t, 7) } }) }),
    add('tech', { key: 'myWo', label: 'My open work orders', href: '/e/workOrders?status=Assigned,In Progress,Rework,Awaiting Approval', v: () => count(ctx, 'workOrders', { status: { $in: ['Assigned', 'In Progress', 'Rework', 'Awaiting Approval'] } }) }),
    add('tech', { key: 'doneWo', label: 'Completed this month', href: '/e/workOrders?status=Completed,Closed', v: () => count(ctx, 'workOrders', { status: { $in: ['Completed', 'Closed'] }, checkOut: { $gte: t.slice(0, 7) } }) }),
    add('purchase store', { key: 'mr', label: 'Requests to fulfil', href: '/e/materialRequests?status=Approved', v: () => count(ctx, 'materialRequests', { status: 'Approved' }) }),
    add('purchase store', { key: 'po', label: 'POs awaiting delivery', href: '/e/purchaseOrders?status=Sent,Partially Received', v: () => count(ctx, 'purchaseOrders', { status: { $in: ['Sent', 'Partially Received'] } }) }),
    add('purchase store director', { key: 'low', label: 'Items to reorder', tone: 'warn', href: '/stock?low=1', v: async () => (await lowStock(ctx)).length }),
    add('purchase accounts', { key: 'match', label: 'Vendor bills in approval', href: '/e/vendorBills?status=Submitted', v: () => count(ctx, 'vendorBills', { status: 'Submitted' }) }),
    add('hr director', { key: 'emp', label: 'Active employees', href: '/e/employees?status=Active', v: () => count(ctx, 'employees', { status: 'Active' }) }),
    add('hr', { key: 'present', label: 'Present today', href: `/e/attendance?from=${t}&to=${t}`, v: () => count(ctx, 'attendance', { date: t, status: { $ne: 'Absent' } }) }),
    add('hr', { key: 'leave', label: 'Leave to approve', tone: 'warn', href: '/e/leaves?status=Submitted', v: () => count(ctx, 'leaves', { status: 'Submitted' }) }),
    add('client', { key: 'cOpen', label: 'Open complaints', href: `/e/tickets?status=${OPEN_T.join(',')}`, v: () => count(ctx, 'tickets', { status: { $in: OPEN_T } }) }),
    add('client', { key: 'cConfirm', label: 'Waiting for your confirmation', tone: 'warn', href: '/e/tickets?status=Awaiting Client', v: () => count(ctx, 'tickets', { status: 'Awaiting Client' }) }),
    add('client', { key: 'cApprove', label: 'Extra work to approve', tone: 'warn', href: '/e/workOrders?status=Awaiting Approval', v: () => count(ctx, 'workOrders', { status: 'Awaiting Approval' }) }),
    add('client', { key: 'cDue', label: 'Invoices due', format: 'money', href: '/e/invoices?status=Posted,Partially Paid', v: () => total(ctx, 'invoices', { status: { $in: ['Posted', 'Partially Paid'] } }, 'balance') }),
  ];
  const charts: Doc = {};
  const fin = role === 'super_admin' || R('director accounts auditor').includes(role);
  if (fin) jobs.push((async () => {
    const r = await c(ctx, 'journal').aggregate([{ $match: { ...(await journalScope(ctx, { from, to, ...pj })) } }, { $unwind: '$lines' }, { $match: { 'lines.account': { $regex: '^[45]' } } }, { $group: { _id: { m: { $substrCP: ['$date', 0, 7] }, t: { $substrCP: ['$lines.account', 0, 1] } }, v: { $sum: { $subtract: ['$lines.credit', '$lines.debit'] } } } }]).toArray() as any[];
    const rows: Doc[] = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7) && rows.length < 24; m = addMonths(m + '-01', 1).slice(0, 7)) rows.push({ month: m, revenue: r2(r.find((x) => x._id.m === m && x._id.t === '4')?.v ?? 0), cost: r2(-(r.find((x) => x._id.m === m && x._id.t === '5')?.v ?? 0)) });
    charts.finance = rows;
  })());
  if (see(ctx, 'leads') && role !== 'amc') jobs.push((async () => { const st = ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won']; const r = await c(ctx, 'leads').aggregate([{ $match: await scoped(ctx, 'leads', { status: { $in: st } }) }, { $group: { _id: '$status', n: { $sum: 1 }, v: { $sum: '$expectedValue' } } }]).toArray() as any[]; charts.pipeline = st.map((s) => ({ label: s, count: r.find((x) => x._id === s)?.n ?? 0, value: r.find((x) => x._id === s)?.v ?? 0, href: `/e/leads?status=${s}` })); })());
  if (see(ctx, 'tickets') && role !== 'tech' && role !== 'bd') jobs.push((async () => { const r = await c(ctx, 'tickets').aggregate([{ $match: await scoped(ctx, 'tickets', { status: { $in: OPEN_T } }) }, { $group: { _id: '$status', n: { $sum: 1 } } }]).toArray() as any[]; charts.tickets = OPEN_T.map((s) => ({ label: s, count: r.find((x) => x._id === s)?.n ?? 0, href: `/e/tickets?status=${s}` })); })());
  if (see(ctx, 'projects') && !['store', 'purchase', 'bd'].includes(role)) jobs.push((async () => {
    const money = !['site'].includes(role), ps = await c(ctx, 'projects').find(await scoped(ctx, 'projects', { status: { $in: ['Mobilisation', 'Active', 'On Hold'] }, ...(project ? { _id: project } : {}) }), { projection: { history: 0 } }).sort({ endDate: 1 }).limit(8).toArray();
    const late = await c(ctx, 'tasks').aggregate([{ $match: { project: { $in: ps.map((p) => p._id) }, status: { $in: ['Not Started', 'In Progress'] }, kind: { $ne: 'Work Package' }, plannedFinish: { $lt: t } } }, { $group: { _id: '$project', n: { $sum: 1 } } }]).toArray() as any[];
    const cs = money && role !== 'estimator' ? await Promise.all(ps.map(async (p) => (await costSheets(ctx, { project: p._id }))[0])) : [];
    charts.projects = ps.map((p) => { const span = Math.max(1, daysBetween(p.startDate, p.endDate)), planned = Math.min(100, Math.max(0, Math.round((daysBetween(p.startDate, t) / span) * 100))), x = cs.find((y) => y?._id === p._id); return { _id: p._id, no: p.no, name: p.name, status: p.status, progress: p.progress || 0, planned, endDate: p.endDate, late: late.find((y) => y._id === p._id)?.n ?? 0, ...(x ? { budget: x.budget, cost: x.cost, margin: x.margin } : {}) }; });
  })());
  await Promise.all(jobs);
  const order = ['cConfirm', 'cApprove', 'cOpen', 'cDue', 'myWo', 'doneWo', 'projects', 'receivable', 'overdueInv', 'payable', 'pipeline', 'tickets', 'sla', 'late', 'ncr', 'low'];
  kpis.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
  return { kpis: kpis.slice(0, role === 'super_admin' ? 12 : 10), charts, from, to, project };
}

/* ------------------------------------------------------- tasks & approvals */
async function approvals(ctx: Ctx) {
  const { role, id } = ctx.user; if (role === 'client' || role === 'auditor') return { rows: [], refs: {} };
  const out = await Promise.all(ENTITY_LIST.filter((e) => e.approval && see(ctx, e.key)).map(async (e) => {
    const f = role === 'super_admin' ? { status: e.approval!.pending } : { status: e.approval!.pending, pendingWith: role, submittedBy: { $ne: id } };
    return (await c(ctx, e.key).find(await scoped(ctx, e.key, f)).sort({ submittedAt: 1 }).limit(100).toArray()).map((d) => ({ entity: e.key, label: e.label, _id: d._id, no: d.no, title: titleOf(e, d), amount: e.approval!.amount && !['site'].includes(role) ? d[e.approval!.amount] ?? null : null, step: d.approval?.steps?.[d.approval.idx]?.label, stepNo: (d.approval?.idx ?? 0) + 1, steps: d.approval?.steps?.length ?? 1, submittedAt: d.submittedAt, by: d.history?.findLast?.((h: Doc) => h.to === 'Submitted')?.byName ?? d.createdByName, version: d.version }));
  }));
  return { rows: out.flat().sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt))) };
}
async function tasks(ctx: Ctx) {
  const { id, role } = ctx.user, rows: Doc[] = [];
  const push = async (k: string, f: Doc, due: string, kind: string) => { const e = must(k); if (!see(ctx, k)) return; for (const d of await c(ctx, k).find(await scoped(ctx, k, f)).limit(100).toArray()) rows.push({ entity: k, label: e.label, _id: d._id, no: d.no, title: titleOf(e, d), status: d.status, due: d[due] ?? null, kind, priority: d.priority ?? null }); };
  await Promise.all([
    push('followUps', { owner: id, status: 'Planned' }, 'dueDate', 'Follow-up'), push('tasks', { owner: id, status: { $in: ['Not Started', 'In Progress'] }, kind: { $ne: 'Work Package' } }, 'plannedFinish', 'Project activity'), push('issues', { owner: id, status: { $in: ['Open', 'In Progress'] } }, 'dueDate', 'Issue'),
    push('ncrs', { owner: id, status: 'Open' }, 'dueDate', 'NCR'), push('correctiveActions', { owner: id, status: 'Open' }, 'dueDate', 'Corrective action'), push('inspections', { inspector: id, status: 'Scheduled' }, 'date', 'Inspection'), push('deviations', { owner: id, status: 'Open' }, 'dueDate', 'Compliance'),
    push('workOrders', { technician: id, status: { $in: ['Assigned', 'In Progress', 'Rework', 'Awaiting Approval'] } }, 'scheduledDate', 'Work order'), push('communications', { assignedTo: id, status: 'Open', createdBy: { $ne: id } }, 'nextDate', 'Conversation'),
    ...(role === 'amc' ? [push('tickets', { status: { $in: ['New', 'Validated', 'Resolved', 'Reopened'] } }, 'resolutionDue', 'Complaint')] : []), ...(role === 'client' ? [push('tickets', { status: 'Awaiting Client' }, 'resolutionDue', 'Confirm resolution'), push('workOrders', { status: 'Awaiting Approval' }, 'scheduledDate', 'Approve extra work')] : []),
    ...(role === 'accounts' ? [push('invoices', { status: 'Approved' }, 'date', 'Post invoice'), push('payments', { status: 'Approved' }, 'date', 'Post payment')] : []),
    ...ENTITY_LIST.filter((e) => e.approval && role !== 'client').map((e) => push(e.key, { status: 'Returned', createdBy: id }, e.dateField ?? 'updatedAt', 'Returned to you')),
  ]);
  return { rows: rows.sort((a, b) => String(a.due ?? '9').localeCompare(String(b.due ?? '9'))), today: today() };
}

/* ---------------------------------------------------------------- screens */
const calendar: Get = async (ctx, q) => {
  const m = /^\d{4}-\d{2}$/.test(q.month ?? '') ? q.month : today().slice(0, 7), a = `${m}-01`, b = `${m}-31`;
  const conf: Record<string, [string, string][]> = { pm: [['pmSchedules', 'dueDate'], ['workOrders', 'scheduledDate']], tender: [['tenders', 'deadline'], ['followUps', 'dueDate']], inspection: [['inspections', 'date'], ['permits', 'validTo']] };
  const out = await Promise.all((conf[q.kind] ?? []).filter(([k]) => see(ctx, k)).map(async ([k, d]) => (await c(ctx, k).find(await scoped(ctx, k, { [d]: { $gte: a, $lte: b + 'T99' }, status: { $ne: 'Cancelled' }, ...(k === 'workOrders' ? { pmSchedule: null } : {}) })).limit(1000).toArray()).map((x) => ({ entity: k, _id: x._id, no: x.no, title: titleOf(must(k), x), status: x.status, date: x[d].length > 10 ? today(new Date(x[d])) : x[d] }))));
  return { month: m, rows: out.flat() };
};
const gantt: Get = async (ctx, q) => {
  const p = await getDoc(ctx, must('projects'), q.project), rows = await c(ctx, 'tasks').find({ project: p._id, status: { $ne: 'Cancelled' } }, { projection: { history: 0 } }).toArray(), t = today();
  assert(see(ctx, 'tasks'), 'No access', 403);
  rows.sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  const leaf = rows.filter((x) => x.kind !== 'Work Package'), end = leaf.reduce((m, x) => (x.plannedFinish > m ? x.plannedFinish : m), ''), late = new Map<string, string>();
  // Latest finish that does not push a successor or the project end; zero float = critical.
  const lf = (x: Rec, seen = new Set<string>()): string => { if (late.has(x._id)) return late.get(x._id)!; if (seen.has(x._id)) return end; seen.add(x._id); let v = end; for (const s of leaf.filter((y) => (y.predecessors ?? []).includes(x._id))) { const l = addDays(lf(s, seen), -(s.duration || 1)); if (l < v) v = l; } late.set(x._id, v); return v; };
  const users = await resolveRefs(ctx, must('tasks').fields, rows);
  return { project: { _id: p._id, no: p.no, name: p.name, startDate: p.startDate, endDate: p.endDate, baselineAt: p.baselineAt ?? null, status: p.status }, today: t, rows: rows.map((x) => { const float = x.kind === 'Work Package' ? null : daysBetween(x.plannedFinish, lf(x)); return { ...present(ctx, must('tasks'), x), float, critical: float !== null && float <= 0 && x.status !== 'Completed', overdue: x.status !== 'Completed' && x.plannedFinish < t }; }), refs: users };
};
const comparison: Get = async (ctx, q) => {
  const r = await getDoc(ctx, must('rfqs'), q.rfq); assert(see(ctx, 'vendorQuotes'), 'No access', 403);
  const quotes = await c(ctx, 'vendorQuotes').find({ rfq: r._id, status: 'Received' }).sort({ total: 1 }).toArray(), vs = new Map((await c(ctx, 'vendors').find({ _id: { $in: r.vendors } }).toArray()).map((v) => [v._id, v])), it = new Map((await c(ctx, 'items').find({ _id: { $in: r.lines.map((l: Doc) => l.item) } }).toArray()).map((i) => [i._id, i]));
  return { status: r.status, awarded: r.awardedVendor, reason: r.awardReason, vendors: r.vendors.map((v: string) => ({ _id: v, name: vs.get(v)?.name, rating: vs.get(v)?.rating ?? null, quoted: quotes.some((x) => x.vendor === v) })), quotes: quotes.map((x, i) => ({ _id: x._id, no: x.no, vendor: x.vendor, name: vs.get(x.vendor)?.name, rank: i + 1, subTotal: x.subTotal, freight: x.freight, gstAmount: x.gstAmount, total: x.total, deliveryDays: x.deliveryDays, paymentTerms: x.paymentTerms })), lines: r.lines.map((l: Doc) => { const rates = quotes.map((x) => ({ vendor: x.vendor, rate: x.lines.find((y: Doc) => y.item === l.item)?.rate ?? null })), v = rates.map((x) => x.rate).filter((x) => x !== null); return { item: it.get(l.item)?.name, unit: it.get(l.item)?.unit, qty: l.qty, rates, low: v.length ? Math.min(...v) : null }; }) };
};
const scenarios: Get = async (ctx, q) => {
  const b = await getDoc(ctx, must('boqs'), q.boq), f = b.tender ? { tender: b.tender } : b.opportunity ? { opportunity: b.opportunity } : { _id: b._id };
  const rows = await c(ctx, 'boqs').find({ ...f, status: { $nin: ['Cancelled', 'Superseded'] } }).sort({ createdAt: 1 }).limit(8).toArray(), keys = [...new Set(rows.flatMap((r) => r.lines.map((l: Doc) => l.description)))] as string[];
  return { rows: rows.map((r) => Object.fromEntries(['_id', 'no', 'scenario', 'status', 'costTotal', 'subTotal', 'discount', 'taxable', 'gstAmount', 'total', 'marginPct'].map((k) => [k, r[k]]))), lines: keys.map((d) => ({ description: d, values: rows.map((r) => { const l = r.lines.find((x: Doc) => x.description === d); return l ? { qty: l.qty, rate: l.rate, amount: l.amount } : null; }) })) };
};
const stock: Get = async (ctx, q) => {
  need(ctx, 'director purchase store accounts auditor pm amc');
  const st = await c(ctx, 'stores').find(await scoped(ctx, 'stores', {})).toArray(), ids = st.map((s) => s._id), low = new Set((await lowStock(ctx)).map((x) => x._id));
  const bal = await c(ctx, 'stockBalances').find({ store: { $in: q.store ? ids.filter((x) => x === q.store) : ids } }).toArray();
  const items = await c(ctx, 'items').find({ status: 'Active' }).sort({ name: 1 }).toArray();
  return { stores: st.map((s) => ({ _id: s._id, name: s.name })), rows: items.map((i) => { const b = bal.filter((x) => x.item === i._id); return { _id: i._id, no: i.no, name: i.name, category: i.category, unit: i.unit, reorderLevel: i.reorderLevel || 0, qty: r3(sum(b, (x) => x.qty)), value: r2(sum(b, (x) => x.value)), low: low.has(i._id), stores: b.map((x) => ({ store: x.store, qty: x.qty })) }; }) };
};
const stockLedger: Get = async (ctx, q) => {
  need(ctx, 'director purchase store accounts auditor pm amc');
  const st = await c(ctx, 'stores').find(await scoped(ctx, 'stores', {})).toArray(), ids = st.map((s) => s._id), page = Math.max(1, Number(q.page) || 1), f: Doc = { store: { $in: q.store ? ids.filter((x) => x === q.store) : ids }, ...(q.item ? { item: String(q.item) } : {}), ...(q.from || q.to ? { date: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } } : {}) };
  const [rows, n] = await Promise.all([c(ctx, 'stockLedger').find(f).sort({ at: -1, _id: -1 }).skip((page - 1) * 50).limit(50).toArray(), c(ctx, 'stockLedger').countDocuments(f)]);
  const nm = async (k: string, key: string, t = 'name') => Object.fromEntries((await c(ctx, k).find({ _id: { $in: rows.map((r) => r[key]).filter(Boolean) } }, { projection: { [t]: 1, no: 1, unit: 1 } }).toArray()).map((x) => [x._id, { name: x[t], no: x.no, unit: x.unit }]));
  return { stores: st.map((s) => ({ _id: s._id, name: s.name })), rows, total: n, page, items: await nm('items', 'item'), projects: await nm('projects', 'project'), workOrders: await nm('workOrders', 'workOrder', 'title'), requests: await nm('materialRequests', 'request', 'purpose') };
};
const ledger: Get = async (ctx, q) => {
  need(ctx, 'director accounts auditor');
  const page = Math.max(1, Number(q.page) || 1), base = await journalScope(ctx, { project: /^[\da-f]{24}$/.test(q.project ?? '') ? q.project : undefined }), acct = String(q.account ?? '') in ACCOUNTS ? String(q.account) : null, party = /^[\da-f]{24}$/.test(q.party ?? '') ? q.party : null;
  const line: Doc = { ...(acct ? { 'lines.account': acct } : {}), ...(party ? { 'lines.party': party } : {}) }, dates: Doc = q.from || q.to ? { date: { ...(q.from ? { $gte: String(q.from) } : {}), ...(q.to ? { $lte: String(q.to) } : {}) } } : {};
  const pipe = [{ $match: { ...base, ...dates } }, { $unwind: '$lines' }, ...(Object.keys(line).length ? [{ $match: line }] : [])];
  const [open, tot, rows] = await Promise.all([
    q.from ? c(ctx, 'journal').aggregate([{ $match: { ...base, date: { $lt: String(q.from) } } }, { $unwind: '$lines' }, { $match: line }, { $group: { _id: null, v: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } } } }]).toArray() : [],
    c(ctx, 'journal').aggregate([...pipe, { $group: { _id: null, d: { $sum: '$lines.debit' }, c: { $sum: '$lines.credit' }, n: { $sum: 1 } } }]).toArray(), c(ctx, 'journal').aggregate([...pipe, { $sort: { date: 1, at: 1, _id: 1 } }, { $skip: (page - 1) * 100 }, { $limit: 100 }]).toArray(),
  ]) as any[][];
  const ids = rows.map((r) => r.lines.party).filter(Boolean), parties: Doc = {}; for (const k of ['clients', 'vendors', 'users']) for (const x of await c(ctx, k).find({ _id: { $in: ids } }, { projection: { name: 1 } }).toArray()) parties[x._id] = x.name;
  return { opening: r2(open[0]?.v ?? 0), debit: r2(tot[0]?.d ?? 0), credit: r2(tot[0]?.c ?? 0), total: tot[0]?.n ?? 0, page, parties, rows: rows.map((r) => ({ _id: `${r._id}:${r.lines.account}`, date: r.date, entity: r.entity, docId: r.docId, no: r.no, narration: r.narration, reversal: !!r.reversalOf, account: r.lines.account, party: r.lines.party, debit: r.lines.debit, credit: r.lines.credit })) };
};
const bankView: Get = async (ctx) => {
  need(ctx, 'accounts director auditor');
  const q = { status: 'Posted', mode: { $ne: 'Cash' }, reconciled: { $ne: true } }, [rc, pm, lines, book, done] = await Promise.all([c(ctx, 'receipts').find(q).sort({ date: 1 }).limit(500).toArray(), c(ctx, 'payments').find(q).sort({ date: 1 }).limit(500).toArray(), c(ctx, 'bankLines').find({ matched: null }).sort({ date: 1 }).limit(500).toArray(), c(ctx, 'journal').aggregate([{ $unwind: '$lines' }, { $match: { 'lines.account': '1100' } }, { $group: { _id: null, v: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } } } }]).toArray(), c(ctx, 'bankLines').find({ matched: { $ne: null } }).sort({ matchedAt: -1 }).limit(50).toArray()]);
  return { book: r2(book[0]?.v ?? 0), docs: [...rc.map((x) => ({ entity: 'receipts', _id: x._id, no: x.no, date: x.date, reference: x.reference, amount: x.amount })), ...pm.map((x) => ({ entity: 'payments', _id: x._id, no: x.no, date: x.date, reference: x.reference, amount: -x.amount }))].sort((a, b) => a.date.localeCompare(b.date)), lines, done };
};

export const VIEWS: Record<string, Get> = {
  dashboard, tasks, approvals, calendar, gantt, comparison, scenarios, stock, stockLedger, ledger, bank: bankView,
  counts: async (ctx) => { after(async () => { await quiet(slaWatch()); await quiet(runDaily()); }); const [n, a] = await Promise.all([c(ctx, 'notifications').countDocuments({ user: ctx.user.id, read: false }), approvals(ctx)]); return { unread: n, approvals: a.rows.length }; },
  notifications: async (ctx, q) => ({ rows: await c(ctx, 'notifications').find({ user: ctx.user.id, ...(q.unread ? { read: false } : {}) }).sort({ at: -1 }).limit(100).toArray() }),
  costSheet: async (ctx, q) => { need(ctx, 'director accounts pm auditor'); return { rows: await costSheets(ctx, /^[\da-f]{24}$/.test(q.project ?? '') ? { project: q.project } : {}) }; },
  renewals: async (ctx) => { need(ctx, 'director amc bd auditor'); return { rows: await amcPerformance(ctx) }; },
  audit: async (ctx, q) => { need(ctx, 'director'); const page = Math.max(1, Number(q.page) || 1), rx = q.q ? { $regex: String(q.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 80), $options: 'i' } : null, f: Doc = { ...(rx ? { $or: [{ no: rx }, { byName: rx }, { summary: rx }, { action: rx }] } : {}), ...(q.entity ? { entity: String(q.entity) } : {}) }; const [rows, n] = await Promise.all([c(ctx, 'audit').find(f).sort({ at: -1 }).skip((page - 1) * 50).limit(50).toArray(), c(ctx, 'audit').countDocuments(f)]); return { rows, total: n, page }; },
  exports: async (ctx) => { need(ctx, ROLE_KEYS.filter((r) => r !== 'client').join(' ')); return { rows: await c(ctx, 'exports').find(['super_admin', 'director'].includes(ctx.user.role) ? {} : { by: ctx.user.id }).sort({ at: -1 }).limit(100).toArray() }; },
  settings: async (ctx) => { need(ctx, ''); return ctx.settings; },
  permissions: async (ctx) => { need(ctx, ''); const verbs: Verb[] = ['view', 'create', 'edit', 'act', 'export']; return { roles: ROLE_KEYS.filter((r) => r !== 'super_admin'), entities: ENTITY_LIST.filter((e) => e.module !== 'admin').map((e) => ({ key: e.key, label: e.plural, module: e.module, cells: Object.fromEntries(ROLE_KEYS.filter((r) => r !== 'super_admin').map((r) => [r, verbs.map((v) => ({ v, base: basePermission(r, e, v), on: can(r, ctx.settings, e, v), locked: !overridable(r, e, v) }))])) })) }; },
  system: async (ctx) => {
    need(ctx, ''); const [stats, daily, backups] = await Promise.all([ctx.db.command({ dbStats: 1 }), c(ctx, 'settings').findOne({ _id: 'job:daily' }), c(ctx, 'backups').find({}).sort({ at: -1 }).limit(20).toArray()]);
    const counts = await Promise.all(ENTITY_LIST.map(async (e) => ({ key: e.key, label: e.plural, n: await c(ctx, e.key).estimatedDocumentCount() })));
    return { database: ctx.db.databaseName, dataSize: stats.dataSize, storageSize: stats.storageSize, objects: stats.objects, lastDaily: daily?.at ?? null, backups, counts, env: { authSecret: !!process.env.AUTH_SECRET, region: process.env.VERCEL_REGION ?? 'local' } };
  },
  timeline: async (ctx, q) => { const e = must(q.entity); assert(can(ctx.user.role, ctx.settings, e, 'view'), 'No access', 403); const d = await getDoc(ctx, e, q.id); if (!see(ctx, 'communications')) return { rows: [] }; return { rows: (await c(ctx, 'communications').find({ $or: [{ relatedId: d._id }, ...(e.key === 'clients' ? [{ client: d._id }] : [])] }).sort({ at: -1 }).limit(100).toArray()).map((x) => present(ctx, must('communications'), x)) }; },
  /** Everything a printed document needs in one call. */
  print: async (ctx, q) => {
    const e = must(q.entity); assert(e.print && see(ctx, e.key), 'This record has no print format.', 403);
    const d = await getDoc(ctx, e, q.id), doc = present(ctx, e, d), kind = e.print!.party, one = async (k: string, id?: string) => (id ? c(ctx, k).findOne({ _id: id }, { projection: { history: 0 } }) : null);
    const pj = d.project ? await one('projects', d.project) : null, p = kind === 'client' ? await one('clients', d.client ?? pj?.client) : kind === 'vendor' ? await one('vendors', d.vendor) : kind === 'employee' ? await one('employees', d.employee) : null, prop = await one('properties', d.property ?? pj?.property);
    const keep = kind === 'employee' ? ['no', 'name', 'designation', 'department', 'joinDate', 'uan', 'esiNo', 'pan', 'bankName'] : ['no', 'name', 'contactName', 'phone', 'email', 'billingAddress', 'address', 'state', 'gstin', 'pan'], items = await resolveRefs(ctx, e.fields, [doc]);
    const hsn = e.key === 'purchaseOrders' ? Object.fromEntries((await c(ctx, 'items').find({ _id: { $in: d.lines.map((l: Doc) => l.item) } }).toArray()).map((i) => [i._id, { hsn: i.hsn, unit: i.unit }])) : ['rfqs', 'grns', 'stockTxns'].includes(e.key) ? Object.fromEntries((await c(ctx, 'items').find({ _id: { $in: d.lines.map((l: Doc) => l.item) } }).toArray()).map((i) => [i._id, { unit: i.unit }])) : {};
    await audit(ctx, e.key, d, 'print');
    return { doc, refs: items, items: hsn, company: ctx.settings.company, party: p && Object.fromEntries(keep.map((k) => [k, p[k] ?? null])), supply: (kind === 'client' ? prop?.state : null) ?? p?.state ?? null, approvedBy: d.approval?.steps?.at(-1)?.byName ?? null };
  },
  attendance: async (ctx) => {
    if (!ctx.user.employee) return { linked: false }; const t = today(), m = t.slice(0, 7);
    const [d, month, e, lv] = await Promise.all([c(ctx, 'attendance').findOne({ employee: ctx.user.employee, date: t }), c(ctx, 'attendance').find({ employee: ctx.user.employee, date: { $gte: `${m}-01` } }).sort({ date: -1 }).toArray(), load(ctx, 'employees', ctx.user.employee), c(ctx, 'leaves').find({ employee: ctx.user.employee, status: 'Approved', from: { $gte: `${t.slice(0, 4)}-01-01` } }).toArray()]);
    const bal = (k: string, l: string) => ({ type: l, left: r2((e[k] || 0) - sum(lv.filter((x) => x.leaveType === l), (x) => x.days)), total: e[k] || 0 });
    return { linked: true, name: e.name, today: d && { inTime: d.inTime, outTime: d.outTime, hours: d.hours, project: d.project }, days: month.map((x) => ({ date: x.date, inTime: x.inTime, outTime: x.outTime, hours: x.hours, status: x.status })), leave: [bal('casualLeave', 'Casual'), bal('sickLeave', 'Sick'), bal('earnedLeave', 'Earned')] };
  },
  search: async (ctx, q) => {
    const s = String(q.q ?? '').trim().slice(0, 60); if (s.length < 2) return { rows: [] };
    const rx = { $regex: s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const r = await Promise.all(ENTITY_LIST.filter((e) => see(ctx, e.key) && e.key !== 'communications').map(async (e) => { const ok = (k: string) => k === 'no' || ctx.user.role !== 'client' || !!e.portal?.fields.includes(k); return (await c(ctx, e.key).find(await scoped(ctx, e.key, { $or: ['no', e.title].filter(ok).map((k) => ({ [k]: rx })) }), { projection: { history: 0 } }).sort({ createdAt: -1 }).limit(4).toArray()).map((d) => ({ entity: e.key, label: e.label, _id: d._id, no: d.no, title: titleOf(e, d), status: d.status })); }));
    return { rows: r.flat().slice(0, 30) };
  },
  lines: async (ctx, q) => {
    const e = must(q.entity), f = e.fields.find((x) => x.key === q.path && x.type === 'table'); assert(f && ['projects', 'subcontracts'].includes(e.key), 'Not available');
    assert(can(ctx.user.role, ctx.settings, e, 'view'), 'No access', 403); const d = await getDoc(ctx, e, q.id);
    if (f.commercial && ['site', 'tech'].includes(ctx.user.role)) return { rows: (d[f.key] ?? []).map((l: Doc) => ({ id: l.id, label: [l.code, l.name].filter(Boolean).join(' · ') })) };
    return { rows: (d[f.key] ?? []).map((l: Doc) => ({ id: l.id, label: [l.itemNo ?? l.code, l.description ?? l.name].filter(Boolean).join(' · '), unit: l.unit, qty: l.qty, description: l.description ?? l.name, ...(['site', 'tech'].includes(ctx.user.role) ? {} : { rate: l.rate }) })) };
  },
};
const quiet = (p: Promise<unknown>) => p.catch((e) => console.error('[job]', e instanceof Error ? e.message : e));

/** Choices for a reference field. Labels only, always scoped. */
export async function lookup(ctx: Ctx, key: string, q: Record<string, string>) {
  const e = must(key), { role } = ctx.user, view = can(role, ctx.settings, e, 'view');
  assert(view || (role !== 'client' && e.lookup === 'staff'), 'No access', 403);
  const and: Doc[] = [view ? await scopeFilter(ctx, e) : {}];
  if (!view && key === 'projects' && projectScoped(role)) and.push({ _id: { $in: await myProjects(ctx) } });
  // A storekeeper or technician may name any active store on a form, even when list access is scoped.
  if (key === 'stores' && role === 'store' && q.any) and[0] = {};
  for (const [k, v] of Object.entries(q)) if (k.startsWith('w.')) { const f = e.fields.find((x) => x.key === k.slice(2)); if ((f && (role !== 'client' || ['client', 'property'].includes(f.key) || e.portal?.fields.includes(f.key))) || k === 'w.status') and.push({ [k.slice(2)]: { $in: String(v).split('|') } }); }
  if (q.q) { const rx = { $regex: String(q.q).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }; and.push({ $or: ['no', e.title, ...(e.key === 'items' ? ['code'] : e.key === 'assets' ? ['tag'] : [])].map((k) => ({ [k]: rx })) }); }
  if (q.ids) and.push({ _id: { $in: String(q.ids).split(',').slice(0, 200) } }); else if (e.statuses.includes('Inactive')) and.push({ status: { $ne: 'Inactive' } });
  const rows = await c(ctx, key).find({ $and: and }, { projection: { history: 0, password: 0 } }).sort({ [e.title]: 1 }).limit(q.ids ? 200 : 40).toArray();
  const extra: Record<string, string[]> = { clients: ['contactName', 'phone', 'email', 'state'], items: ['unit', 'gst', 'hsn'], projects: ['client', 'property'], properties: ['client'], assets: ['client', 'property'], users: ['role'], invoices: ['balance'], vendorBills: ['balance'], subBills: ['balance'], payrolls: ['balance'], expenses: ['total'], subcontracts: ['project', 'vendor'], purchaseOrders: ['vendor', 'store', 'project'] };
  if (key === 'rateItems') extra.rateItems = ['unit', 'spec', 'material', 'wastage', 'labour', 'equipment', 'subcontract', 'overhead', 'margin', 'gst'];
  if (key === 'items' && !['site', 'tech'].includes(role)) extra.items.push('stdRate');
  return { rows: rows.map((r) => ({ _id: r._id, no: r.no, label: titleOf(e, r), status: r.status, data: Object.fromEntries((extra[key] ?? []).map((k) => [k, r[k]])) })) };
}

/* ----------------------------------------------------------------- writes */
export const COMMANDS: Record<string, Post> = {
  readNotifications: async (ctx, b) => { await c(ctx, 'notifications').updateMany({ user: ctx.user.id, ...(b.id ? { _id: String(b.id) } : {}) }, { $set: { read: true } }); return {}; },
  /** Check-in / out. Offline captures carry their own time and are safe to repeat. */
  attendance: async (ctx, b) => withTx(async (session) => {
    const x = { ...ctx, session }; assert(ctx.user.employee, 'Your login is not linked to an employee record yet. Ask the administrator to link it in Users.');
    const emp = await load(x, 'employees', ctx.user.employee); assert(['Active', 'On Notice', 'Onboarding'].includes(emp.status), 'This employee record is not active.');
    const when = b.at && Math.abs(Date.now() - Date.parse(b.at)) < 3 * 864e5 && Date.parse(b.at) <= Date.now() + 3e5 ? new Date(b.at) : new Date(), date = today(when), tm = nowTime(when), geo = b.geo ? String(b.geo).slice(0, 60) : null;
    const d = await c(x, 'attendance').findOne({ employee: emp._id, date }, S(x));
    if (b.kind === 'in') {
      if (d?.inTime) { if (b.offline) return { message: 'Already checked in' }; throw new AppError(409, `You already checked in at ${d.inTime}.`); }
      if (b.project) await getDoc(x, must('projects'), String(b.project)).catch(async () => { const p = await load(x, 'projects', String(b.project)); assert(!projectScoped(ctx.user.role), `You are not on the team of ${p.no}.`, 403); });
      if (d) await c(x, 'attendance').updateOne({ _id: d._id }, { $set: { inTime: tm, inGeo: geo, status: 'Present' } }, S(x)); else await insert(x, 'attendance', { employee: emp._id, date, inTime: tm, inGeo: geo, project: b.project || null }, { status: 'Present' });
      return { message: `Checked in at ${tm}` };
    }
    assert(b.kind === 'out', 'Invalid request'); assert(d?.inTime, 'Check in first.');
    if (d.outTime && b.offline) return { message: 'Already checked out' };
    const hours = workedHours(d.inTime, tm); await c(x, 'attendance').updateOne({ _id: d._id }, { $set: { outTime: tm, outGeo: geo, hours, status: dayStatus(x, hours), updatedAt: new Date().toISOString() }, $inc: { version: 1 } }, S(x));
    await audit(x, 'attendance', d, 'check-out', tm); return { message: `Checked out at ${tm}` };
  }),
  bankImport: async (ctx, b) => {
    need(ctx, 'accounts director'); assert(Array.isArray(b.rows) && b.rows.length && b.rows.length <= 2000, 'Import between 1 and 2,000 lines.');
    let added = 0; for (const r of b.rows) {
      const amount = r2(r.amount), date = String(r.date ?? ''); assert(/^\d{4}-\d{2}-\d{2}$/.test(date) && amount, `Line ${b.rows.indexOf(r) + 1}: date must be YYYY-MM-DD and amount must be a number.`);
      const key = `${date}|${amount}|${String(r.description ?? '').trim().slice(0, 200)}|${b.rows.slice(0, b.rows.indexOf(r)).filter((y: Doc) => y.date === r.date && y.amount === r.amount && y.description === r.description).length}`;
      const u = await c(ctx, 'bankLines').updateOne({ key }, { $setOnInsert: { _id: newId(), key, date, amount, description: String(r.description ?? '').trim().slice(0, 200), matched: null, by: ctx.user.id } }, { upsert: true }); added += u.upsertedCount;
    }
    await audit(ctx, 'bankLines', null, 'import', `${added} lines`); return { message: `${added} new line(s) imported${added < b.rows.length ? `, ${b.rows.length - added} already present` : ''}` };
  },
  bankMatch: async (ctx, b) => withTx(async (session) => {
    const x = { ...ctx, session }; need(ctx, 'accounts director'); assert(['receipts', 'payments'].includes(b.entity), 'Invalid record'); const l = await c(x, 'bankLines').findOne({ _id: String(b.line) }, S(x)), d = await load(x, b.entity, String(b.id)); assert(l && !l.matched, 'This bank line is already matched.');
    assert(d.status === 'Posted' && !d.reconciled, `${d.no} is not open for reconciliation.`); const amount = b.entity === 'receipts' ? d.amount : -d.amount; assert(Math.abs(amount - l.amount) < 0.005, `Amounts differ: bank ${l.amount}, book ${amount}.`);
    await c(x, 'bankLines').updateOne({ _id: l._id }, { $set: { matched: { entity: b.entity, id: d._id, no: d.no }, matchedAt: new Date().toISOString(), matchedBy: ctx.user.name } }, S(x)); await c(x, b.entity).updateOne({ _id: d._id }, { $set: { reconciled: true, reconciledOn: l.date }, $inc: { version: 1 } }, S(x)); await audit(x, b.entity, d, 'reconcile', `Bank line ${l.date} ${l.amount}`); return { message: `${d.no} reconciled` };
  }),
  bankUnmatch: async (ctx, b) => withTx(async (session) => {
    const x = { ...ctx, session }; need(ctx, 'accounts director'); const l = await c(x, 'bankLines').findOne({ _id: String(b.line) }, S(x)); assert(l?.matched, 'This line is not matched.');
    await c(x, l.matched.entity).updateOne({ _id: l.matched.id }, { $set: { reconciled: false }, $inc: { version: 1 } }, S(x)); await c(x, 'bankLines').updateOne({ _id: l._id }, { $set: { matched: null } }, S(x)); await audit(x, l.matched.entity, { _id: l.matched.id, no: l.matched.no } as Rec, 'unreconcile'); return { message: 'Match removed' };
  }),
  settings: async (ctx, b) => {
    need(ctx, ''); const cur = ctx.settings as any, set: Doc = {}, n = (v: any, l: string, max = 1e7) => { const x = Number(v); assert(Number.isFinite(x) && x >= 0 && x <= max, `${l} must be a number of 0 or more.`); return x; };
    if (b.company) set.company = Object.fromEntries(Object.keys(cur.company).map((k) => [k, String(b.company[k] ?? '').slice(0, 1000)]));
    if (b.sla) set.sla = Object.fromEntries(['Low', 'Medium', 'High', 'Critical'].map((k) => [k, { response: n(b.sla[k]?.response, `${k} response`), resolution: n(b.sla[k]?.resolution, `${k} resolution`) }]));
    if (b.maintenance) set.maintenance = Object.fromEntries(Object.keys(cur.maintenance).map((k) => [k, n(b.maintenance[k], k, 366)]));
    if (b.payroll) { const p = b.payroll; assert(Array.isArray(p.ptSlabs) && p.ptSlabs.length, 'Add at least one professional tax slab.'); set.payroll = { ...Object.fromEntries(['pfRate', 'pfWageCeiling', 'esiRate', 'esiEmployerRate', 'esiWageCeiling', 'fullDayHours', 'halfDayHours'].map((k) => [k, n(p[k], k)])), ptSlabs: p.ptSlabs.map((s: Doc) => ({ upTo: n(s.upTo, 'Slab'), amount: n(s.amount, 'Slab amount') })).sort((a: Doc, z: Doc) => (a.upTo || Infinity) - (z.upTo || Infinity)), weeklyOff: (p.weeklyOff ?? []).map(Number).filter((d: number) => d >= 0 && d <= 6) }; }
    if (b.holidays) set.holidays = b.holidays.filter((h: Doc) => /^\d{4}-\d{2}-\d{2}$/.test(h.date)).map((h: Doc) => ({ date: h.date, name: String(h.name ?? '').slice(0, 100) })).sort((a: Doc, z: Doc) => a.date.localeCompare(z.date));
    if (b.masters) for (const [k, v] of Object.entries(b.masters)) if (k in cur.masters && Array.isArray(v)) { const l = [...new Set(v.map((s) => String(s).trim().slice(0, 100)).filter(Boolean))]; assert(l.length, `${k} needs at least one value.`); set[`masters.${k}`] = l; }
    assert(Object.keys(set).length, 'Nothing to save'); await c(ctx, 'settings').updateOne({ _id: 'main' }, { $set: set }, { upsert: true }); await audit(ctx, 'settings', null, 'update', Object.keys(set).join(', ')); return { message: 'Settings saved' };
  },
  permission: async (ctx, b) => {
    need(ctx, ''); const e = must(String(b.entity)), role = String(b.role) as Role, v = String(b.verb) as Verb; assert(ROLE_KEYS.includes(role) && ['view', 'create', 'edit', 'act', 'export'].includes(v), 'Invalid permission'); assert(overridable(role, e, v), 'This permission is fixed by the access policy.');
    const on = b.on === true, path = `permissions.${role}.${e.key}.${v}`; await c(ctx, 'settings').updateOne({ _id: 'main' }, on === basePermission(role, e, v) ? { $unset: { [path]: '' } } : { $set: { [path]: on } }, { upsert: true }); await audit(ctx, 'permissions', null, on ? 'grant' : 'revoke', `${role} · ${e.plural} · ${v}`); return {};
  },
  daily: async (ctx) => { need(ctx, 'director'); const r = await runDaily(true); await audit(ctx, 'settings', null, 'run-automation', JSON.stringify(r)); return { ...r, message: `Automation finished: ${(r as any).workOrders} work orders, ${(r as any).invoices} invoices, ${(r as any).alerts} alerts checked` }; },
};
void rowId;
