import type { Doc } from '@/config/types';
import { fmtDate, addDays, addHours, addMonths, FREQ_MONTHS, r2, r3, today } from '@/lib/format';
import { newId } from '../db';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert } from '../errors';
import { find, insert, load, notify, patch, type Hooks } from '../engine';
import { move, post } from '../ledger';
import { range } from './commercial';

const now = () => new Date().toISOString();

/** Splits a term into billing periods; the last period absorbs rounding. */
export function billingSchedule(start: string, end: string, freq: string, o: { total?: number; each?: number }) {
  const step = FREQ_MONTHS[freq], rows: Doc[] = [];
  for (let k = 0; addMonths(start, k * step) <= end; k++) {
    const from = addMonths(start, k * step), to = addDays(addMonths(start, (k + 1) * step), -1);
    rows.push({ id: newId(), period: `${fmtDate(from)} to ${fmtDate(to < end ? to : end)}`, dueDate: from, amount: o.each ?? 0, invoice: null });
  }
  if (o.total !== undefined && rows.length) { const each = r2(o.total / rows.length); rows.forEach((r, i) => { r.amount = i === rows.length - 1 ? r2(o.total! - each * (rows.length - 1)) : each; }); }
  return rows;
}
async function planVisits(ctx: Ctx, d: Rec, kind: 'amc' | 'agreement') {
  const step = FREQ_MONTHS[d.visitFrequency]; if (!step) return 0;
  const assets: (Rec | null)[] = kind === 'amc' ? await find(ctx, 'assets', { _id: { $in: d.assets } }) : [null];
  let n = 0;
  for (const a of assets) for (let k = 0; addMonths(d.startDate, k * step) <= d.endDate; k++) {
    await insert(ctx, 'pmSchedules', { title: `${a ? a.name : d.title} – visit ${k + 1}`, client: d.client, property: d.property, asset: a?._id ?? null, [kind]: d._id, dueDate: addMonths(d.startDate, k * step), technician: d.technician ?? null }); n++;
  }
  return n;
}
/** Raises the next unbilled period as a draft invoice. */
export async function billNext(ctx: Ctx, kind: 'amcs' | 'agreements', d: Rec, upTo?: string): Promise<Rec | null> {
  const row = (d.billing ?? []).find((b: Doc) => !b.invoice && (!upTo || b.dueDate <= upTo));
  if (!row) return null;
  const cl = await load(ctx, 'clients', d.client), amc = kind === 'amcs';
  const inv = await insert(ctx, 'invoices', { subject: `${d.title} – ${row.period}`, source: amc ? 'AMC' : 'Regular Maintenance', client: d.client, property: d.property, [amc ? 'amc' : 'agreement']: d._id, date: today(), dueDate: addDays(today(), cl.creditDays ?? 30), terms: ctx.settings.company.invoiceTerms, lines: [{ description: `${amc ? 'Annual maintenance charges' : 'Maintenance service charges'} for ${row.period}`, hsn: '998719', unit: 'LS', qty: 1, rate: row.amount, gst: d.gst ?? 18 }] }, { note: `Periodic bill of ${d.no}` });
  row.invoice = inv._id;
  return inv;
}
const billAction = (kind: 'amcs' | 'agreements') => async (ctx: Ctx, d: Rec) => {
  assert(d.billing?.length, 'This agreement is billed per job. Create the invoice from the work order.');
  const inv = await billNext(ctx, kind, d); assert(inv, 'All billing periods are already invoiced.');
  return { redirect: `/e/invoices/${inv._id}`, message: `Draft invoice ${inv.no} created` };
};

/** The active AMC or service agreement that covers a job, and its SLA. */
async function coverage(ctx: Ctx, d: { asset?: string | null; property: string }) {
  const t = today(), term = { status: 'Active', startDate: { $lte: t }, endDate: { $gte: t } };
  if (d.asset) { const a = await c(ctx, 'amcs').findOne({ ...term, assets: d.asset }, S(ctx)); if (a) return { amc: a, agreement: null }; }
  const g = await c(ctx, 'agreements').findOne({ ...term, property: d.property }, S(ctx));
  return { amc: null, agreement: g };
}
const slaHours = (ctx: Ctx, cov: { amc: Rec | null; agreement: Rec | null }, priority: string) => {
  const s = cov.amc ?? cov.agreement, base = ctx.settings.sla[priority] ?? ctx.settings.sla.Medium;
  // Contract SLA applies; urgent priorities can only make it tighter.
  return s ? { response: Math.min(s.responseHours, ['High', 'Critical'].includes(priority) ? base.response : Infinity), resolution: Math.min(s.resolutionHours, ['High', 'Critical'].includes(priority) ? base.resolution : Infinity) } : base;
};
async function checklistFor(ctx: Ctx, d: Rec) {
  let t: Rec | null = d.checklistTemplate ? await load(ctx, 'checklists', d.checklistTemplate) : null;
  if (!t && d.asset) { const a = await load(ctx, 'assets', d.asset); t = await c(ctx, 'checklists').findOne({ status: 'Active', use: d.woType === 'Preventive' ? 'Preventive maintenance' : 'Service', assetCategory: a.category }, S(ctx)); }
  if (!t) return [];
  d.checklistTemplate = t._id;
  return t.items.map((i: Doc) => ({ id: newId(), item: i.item, criteria: i.criteria, result: null, reading: null, remark: null }));
}
export async function createPmOrder(ctx: Ctx, s: Rec) {
  const amc = s.amc ? await load(ctx, 'amcs', s.amc) : null;
  return insert(ctx, 'workOrders', { title: s.title, woType: 'Preventive', category: 'Other', priority: 'Medium', client: s.client, property: s.property, asset: s.asset, amc: s.amc, agreement: s.agreement, pmSchedule: s._id, technician: s.technician ?? amc?.technician ?? null, scheduledDate: s.dueDate < today() ? today() : s.dueDate }, { note: `PM visit ${s.no}` });
}
const syncTicket = async (ctx: Ctx, wo: Rec, set: Doc, status?: string, action?: string, note?: string) => { if (wo.ticket) await patch(ctx, 'tickets', wo.ticket, set, status ? { status, action, note } : {}); };

/** Issues parts from stock (only the difference if the visit report changed after rework). */
async function issueParts(ctx: Ctx, d: Rec) {
  let cost = 0;
  const base = { kind: 'Work order issue', entity: 'workOrders', docId: d._id, no: d.no, date: today(), workOrder: d._id, ticket: d.ticket };
  const want: Record<string, number> = {};
  for (const p of d.parts ?? []) want[`${p.store}:${p.item}`] = r3((want[`${p.store}:${p.item}`] ?? 0) + p.qty);
  const had: Record<string, number> = d.partsIssued ?? {};
  for (const k of new Set([...Object.keys(want), ...Object.keys(had)])) {
    const diff = r3((want[k] ?? 0) - (had[k] ?? 0)); if (!diff) continue;
    const [store, item] = k.split(':'), v = await move(ctx, { ...base, store, item, qty: -diff });
    cost += diff > 0 ? v : -v;
  }
  d.partsIssued = want; d.partsCost = r2((d.partsCost || 0) + cost);
  if (cost) await post(ctx, { date: today(), entity: 'workOrders', docId: d._id, no: d.no, narration: `Parts used on ${d.no}`, workOrder: d._id, amc: d.amc, client: d.client, lines: [{ account: '5100', debit: r2(cost) }, { account: '1300', credit: r2(cost) }] });
}

export const maintenanceHooks: Record<string, Hooks> = {
  assets: {
    beforeSave: async (ctx, d) => { if (d.tag) { const o = await c(ctx, 'assets').findOne({ client: d.client, tag: d.tag, _id: { $ne: d._id } }, S(ctx)); assert(!o, `Asset tag ${d.tag} is already used by ${o?.no}.`); } },
    actions: {
      down: async (_ctx, d) => { d.downSince = now(); },
      up: async (_ctx, d) => { if (d.downSince) d.downtimeHours = r2((d.downtimeHours || 0) + (Date.now() - Date.parse(d.downSince)) / 36e5); d.downSince = null; },
      retire: async (ctx, d) => { await c(ctx, 'pmSchedules').updateMany({ asset: d._id, status: { $in: ['Planned', 'Missed'] } }, { $set: { status: 'Cancelled', active: false } }, S(ctx)); },
    },
  },
  agreements: {
    beforeSave: (_ctx, d) => { range(d.startDate, d.endDate); if (d.billingMode && d.billingMode !== 'Per job') assert(d.periodicAmount > 0, 'Enter the periodic amount for periodic billing.'); },
    actions: {
      approve: async (ctx, d) => { if (d.billingMode !== 'Per job') d.billing = billingSchedule(d.startDate, d.endDate, d.billingMode, { each: d.periodicAmount }); const n = await planVisits(ctx, d, 'agreement'); return n ? { message: `${n} planned visits scheduled` } : undefined; },
      bill: billAction('agreements'),
      cancel: async (ctx, d) => { await c(ctx, 'pmSchedules').updateMany({ agreement: d._id, status: { $in: ['Planned', 'Missed'] } }, { $set: { status: 'Cancelled', active: false } }, S(ctx)); },
    },
  },
  amcs: {
    beforeSave: (_ctx, d) => { range(d.startDate, d.endDate); if (d.endDate) d.renewalDate = addDays(d.endDate, 1); },
    actions: {
      activate: async (ctx, d) => {
        const clash = await c(ctx, 'amcs').findOne({ _id: { $nin: [d._id, d.previous].filter(Boolean) }, status: 'Active', assets: { $in: d.assets }, startDate: { $lte: d.endDate }, endDate: { $gte: d.startDate } }, S(ctx));
        assert(!clash, `Some assets are already covered by ${clash?.no} in this period.`);
        d.billing = billingSchedule(d.startDate, d.endDate, d.billingFrequency, { total: d.price });
        const n = await planVisits(ctx, d, 'amc');
        await c(ctx, 'assets').updateMany({ _id: { $in: d.assets } }, { $set: { amc: d._id } }, S(ctx));
        if (d.previous) { const p = await load(ctx, 'amcs', d.previous); if (['Active', 'Expired'].includes(p.status) && p.endDate < d.startDate) await patch(ctx, 'amcs', p._id, { renewedBy: d._id }, p.endDate < today() ? { status: 'Renewed', action: 'Renewed', note: d.no } : { note: `Renewed by ${d.no}` }); }
        if (d.opportunity) await patch(ctx, 'opportunities', d.opportunity, {}, { status: 'Won', action: 'Won', note: d.no });
        await notify(ctx, { client: d.client, property: d.property, users: [d.coordinator, d.technician], title: `AMC ${d.no} is active`, body: `${d.title}: ${n} preventive visits planned`, entity: 'amcs', docId: d._id });
        return { message: `AMC active: ${n} PM visits and ${d.billing.length} billing periods created` };
      },
      bill: billAction('amcs'),
      renew: async (ctx, d, i) => {
        range(i.startDate, i.endDate); assert(i.startDate > d.endDate, 'The renewal must start after the current contract ends.');
        const keep = ['title', 'client', 'property', 'assets', 'inclusions', 'exclusions', 'visitFrequency', 'responseHours', 'resolutionHours', 'coordinator', 'technician', 'gst', 'billingFrequency'];
        const n = await insert(ctx, 'amcs', { ...Object.fromEntries(keep.map((k) => [k, d[k]])), ...i, previous: d._id }, { note: `Renewal of ${d.no}` });
        d.renewedBy = n._id;
        return { redirect: `/e/amcs/${n._id}`, message: `Renewal proposal ${n.no} created` };
      },
      cancel: async (ctx, d) => {
        await c(ctx, 'pmSchedules').updateMany({ amc: d._id, status: { $in: ['Planned', 'Missed'] } }, { $set: { status: 'Cancelled', active: false } }, S(ctx));
        await c(ctx, 'assets').updateMany({ amc: d._id }, { $set: { amc: null } }, S(ctx));
        if (d.previous) await patch(ctx, 'amcs', d.previous, { renewedBy: null });
      },
      reject: async (ctx, d) => { if (d.previous) await patch(ctx, 'amcs', d.previous, { renewedBy: null }); },
    },
  },
  pmSchedules: {
    actions: { createWo: async (ctx, d) => { const wo = await createPmOrder(ctx, d); d.workOrder = wo._id; return { status: 'Work Order Created', redirect: `/e/workOrders/${wo._id}`, message: `Work order ${wo.no} created` }; } },
  },
  workOrders: {
    beforeSave: async (ctx, d, prev) => {
      if (!prev) {
        if (!d.amc && !d.agreement) { const cov = await coverage(ctx, d as any); d.amc = cov.amc?._id ?? null; d.agreement = cov.agreement?._id ?? null; }
        const amc = d.amc ? await load(ctx, 'amcs', d.amc) : null, agr = d.agreement ? await load(ctx, 'agreements', d.agreement) : null;
        d.slaDue ??= ['Preventive', 'Planned'].includes(d.woType) ? `${d.scheduledDate}T18:29:59.000Z` : addHours(now(), slaHours(ctx, { amc, agreement: agr }, d.priority).resolution);
        if (!d.checklist?.length) d.checklist = await checklistFor(ctx, d);
        d.reworkCount ??= 0;
      } else if (d.checklistTemplate && d.checklistTemplate !== prev.checklistTemplate) d.checklist = await checklistFor(ctx, d);
      if (d.technician && d.status === 'Open') d.status = 'Assigned';
      if (!d.technician && d.status === 'Assigned') d.status = 'Open';
    },
    afterCreate: async (ctx, d) => { if (d.technician && ctx.user.id === 'system') await notify(ctx, { users: [d.technician], title: `Work order ${d.no} assigned to you`, body: d.title, entity: 'workOrders', docId: d._id }); },
    actions: {
      assign: async (ctx, d) => { await notify(ctx, { users: [d.technician], title: `Work order ${d.no} assigned to you`, body: d.title, entity: 'workOrders', docId: d._id }); await syncTicket(ctx, d, { technician: d.technician }); },
      checkIn: async (ctx, d) => {
        assert(d.technician, 'Assign a technician first.');
        d.checkIn = now(); d.checkOut = null;
        if (d.ticket) { const t = await load(ctx, 'tickets', d.ticket); await syncTicket(ctx, d, { respondedAt: t.respondedAt ?? now() }, 'In Progress', 'Technician on site', d.no); }
      },
      report: async (ctx, d) => { await syncTicket(ctx, d, { expectedCompletion: d.expectedCompletion, resolution: d.workDone }); },
      requestScope: async (ctx, d) => {
        assert(d.scopeStatus !== 'Approved', 'Additional work was already approved on this order. Create a separate work order for more.');
        d.scopeStatus = 'Pending'; d.scopeDecision = null;
        await notify(ctx, { client: d.client, property: d.property, roles: ['amc'], title: `Approval needed: additional work on ${d.no}`, body: `${d.scopeDescription} (₹${d.scopeAmount} + GST)`, level: 'warning', entity: 'workOrders', docId: d._id });
      },
      approveScope: async (ctx, d) => { d.scopeStatus = 'Approved'; d.scopeDecision = ctx.user.name; await notify(ctx, { users: [d.technician], roles: ['amc'], title: `Additional work approved on ${d.no}`, entity: 'workOrders', docId: d._id }); },
      declineScope: async (ctx, d) => { d.scopeStatus = 'Declined'; d.scopeDecision = ctx.user.name; await notify(ctx, { users: [d.technician], roles: ['amc'], title: `Additional work declined on ${d.no}`, entity: 'workOrders', docId: d._id }); },
      complete: async (ctx, d) => {
        assert(d.diagnosis && d.workDone, 'Save the visit report with diagnosis and work done first.');
        const left = (d.checklist ?? []).filter((x: Doc) => !x.result).length; assert(!left, `${left} checklist item(s) have no result.`);
        await issueParts(ctx, d);
        d.checkOut = now();
        if (d.asset && d.condition) await patch(ctx, 'assets', d.asset, { condition: d.condition });
        if (d.pmSchedule) await patch(ctx, 'pmSchedules', d.pmSchedule, { completedOn: today() }, { status: 'Completed', action: 'Completed', note: d.no });
        await syncTicket(ctx, d, { resolution: d.workDone, resolvedAt: now() }, 'Resolved', 'Resolved by technician', d.no);
        await notify(ctx, { roles: ['amc'], ...(d.ticket ? {} : { client: d.client, property: d.property }), title: `${d.no} completed – ${d.ticket ? 'check the resolution' : 'please confirm'}`, body: d.title, entity: d.ticket ? 'tickets' : 'workOrders', docId: d.ticket ?? d._id });
      },
      confirm: async (_ctx, d) => { d.confirmedAt = now(); },
      rework: async (ctx, d) => { d.reworkCount = (d.reworkCount || 0) + 1; await notify(ctx, { users: [d.technician], roles: ['amc'], level: 'warning', title: `${d.no} needs rework`, body: d.title, entity: 'workOrders', docId: d._id }); },
      corrective: async (ctx, d, i) => {
        const t = await insert(ctx, 'tickets', { title: `Defect: ${d.title}`.slice(0, 200), client: d.client, property: d.property, asset: d.asset, category: d.category, priority: i.priority, location: d.location || 'See work order', description: d.defects, sourceWorkOrder: d._id }, { status: 'Validated', note: `Defect found on ${d.no}` });
        d.correctiveTicket = t._id;
        return ctx.user.role === 'tech' ? { message: `Corrective ticket ${t.no} created` } : { redirect: `/e/tickets/${t._id}`, message: `Corrective ticket ${t.no} created` };
      },
      invoice: async (ctx, d, i) => {
        const lines: Doc[] = (i.charges ?? []).map((x: Doc) => ({ description: x.description, hsn: '998719', unit: 'Job', qty: x.qty, rate: x.rate, gst: x.gst ?? 18 }));
        for (const p of (d.parts ?? []).filter((x: Doc) => x.chargeable)) { const it = await load(ctx, 'items', p.item); lines.push({ description: it.name, hsn: it.hsn, unit: it.unit, qty: p.qty, rate: p.rate ?? it.stdRate ?? 0, gst: it.gst ?? 18 }); }
        if (d.scopeStatus === 'Approved') lines.push({ description: d.scopeDescription, hsn: '998719', unit: 'LS', qty: 1, rate: d.scopeAmount, gst: 18 });
        assert(lines.some((l) => l.qty * l.rate > 0), 'There is nothing to charge. Add a service charge.');
        const cl = await load(ctx, 'clients', d.client);
        const inv = await insert(ctx, 'invoices', { subject: `Service ${d.no}: ${d.title}`.slice(0, 300), source: d.amc ? 'AMC' : 'Regular Maintenance', client: d.client, property: d.property, workOrder: d._id, amc: d.amc, agreement: d.agreement, date: today(), dueDate: addDays(today(), cl.creditDays ?? 30), lines, terms: ctx.settings.company.invoiceTerms });
        d.invoice = inv._id;
        return { redirect: `/e/invoices/${inv._id}`, message: `Draft invoice ${inv.no} created` };
      },
      cancel: async (ctx, d) => {
        assert(!Object.keys(d.partsIssued ?? {}).length, 'Parts were already issued on this work order, so it cannot be cancelled.');
        if (d.pmSchedule) await patch(ctx, 'pmSchedules', d.pmSchedule, { workOrder: null }, { status: 'Planned', action: 'Work order cancelled', note: d.no });
        await syncTicket(ctx, d, { workOrder: null, technician: null }, 'Validated', 'Work order cancelled', d.no);
      },
    },
  },
  tickets: {
    beforeSave: async (ctx, d, prev) => {
      if (!prev) {
        d.receivedAt = now(); d.reopenCount = 0;
        const cov = await coverage(ctx, d as any); d.amc = cov.amc?._id ?? null; d.agreement = cov.agreement?._id ?? null;
        const since = new Date(Date.now() - ctx.settings.maintenance.repeatDays * 864e5).toISOString();
        d.repeat = !!(await c(ctx, 'tickets').findOne({ receivedAt: { $gte: since }, status: { $ne: 'Cancelled' }, ...(d.asset ? { asset: d.asset } : { property: d.property, category: d.category, location: d.location }) }, S(ctx)));
      }
      if (!prev || prev.priority !== d.priority) await setSla(ctx, d);
    },
    afterCreate: async (ctx, d) => { await notify(ctx, { roles: ['amc'], title: `New complaint ${d.no}${d.repeat ? ' (repeat)' : ''}`, body: `${d.priority}: ${d.title}`, level: d.priority === 'Critical' ? 'critical' : 'info', entity: 'tickets', docId: d._id }); },
    actions: {
      validate: async (ctx, d) => { d.respondedAt ??= now(); await setSla(ctx, d); await notify(ctx, { client: d.client, property: d.property, title: `Complaint ${d.no} is being processed`, body: d.title, entity: 'tickets', docId: d._id }); },
      assign: async (ctx, d, i) => {
        d.respondedAt ??= now(); d.technician = i.technician;
        let wo: Rec;
        if (d.workOrder) wo = await patch(ctx, 'workOrders', d.workOrder, { technician: i.technician, scheduledDate: i.scheduledDate }, { status: 'Assigned', action: 'Reassigned for rework', note: d.no });
        else wo = await insert(ctx, 'workOrders', { title: d.title, woType: 'Corrective', category: d.category, priority: d.priority, description: d.description, client: d.client, property: d.property, asset: d.asset, location: d.location, amc: d.amc, agreement: d.agreement, ticket: d._id, technician: i.technician, scheduledDate: i.scheduledDate, slaDue: d.resolutionDue, beforePhotos: d.photos }, { status: 'Open', note: `Complaint ${d.no}` });
        d.workOrder = wo._id;
        await notify(ctx, { users: [i.technician], client: d.client, property: d.property, title: `Complaint ${d.no} assigned`, body: `${d.title} – visit planned ${i.scheduledDate}`, entity: 'tickets', docId: d._id });
        return { message: `Work order ${wo.no} assigned` };
      },
      verify: async (ctx, d) => { await notify(ctx, { client: d.client, property: d.property, title: `Please confirm: complaint ${d.no} resolved?`, body: d.resolution ?? d.title, entity: 'tickets', docId: d._id }); },
      sendBack: (ctx, d) => reopen(ctx, d, false),
      notResolved: (ctx, d) => reopen(ctx, d, true),
      confirm: async (ctx, d, i) => { if (d.workOrder) await patch(ctx, 'workOrders', d.workOrder, { confirmedBy: ctx.user.name, confirmedAt: now(), rating: i.rating }, { status: 'Closed', action: 'Closed with complaint', note: d.no }); },
    },
  },
};
async function setSla(ctx: Ctx, d: Rec) {
  const h = slaHours(ctx, { amc: d.amc ? await load(ctx, 'amcs', d.amc) : null, agreement: d.agreement ? await load(ctx, 'agreements', d.agreement) : null }, d.priority);
  d.responseDue = addHours(d.receivedAt, h.response); d.resolutionDue = addHours(d.receivedAt, h.resolution);
}
async function reopen(ctx: Ctx, d: Rec, byClient: boolean) {
  d.resolvedAt = null; if (byClient) d.reopenCount = (d.reopenCount || 0) + 1;
  if (d.workOrder) { const w = await load(ctx, 'workOrders', d.workOrder); await patch(ctx, 'workOrders', w._id, { reworkCount: (w.reworkCount || 0) + 1 }, { status: 'Rework', action: byClient ? 'Client: not resolved' : 'Supervisor: rework', note: d.no }); }
  await notify(ctx, { users: [d.technician], roles: ['amc'], level: 'warning', title: `Complaint ${d.no} reopened`, body: d.title, entity: 'tickets', docId: d._id });
}
