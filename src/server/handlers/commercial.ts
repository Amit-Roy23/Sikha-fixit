import type { Doc } from '@/config/types';
import { getEntity } from '@/config';
import { STATE_CODES } from '@/config/gst';
import { addDays, addMonths, r2, sum, today } from '@/lib/format';
import { newId } from '../db';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert, bad } from '../errors';
import { can } from '../perm';
import { find, getDoc, insert, load, notify, patch, type Hooks } from '../engine';

export const range = (a: string | null, b: string | null, what = 'End date') => { if (a && b) assert(b >= a, `${what} cannot be before the start date.`); };
export const checkGstin = (gstin: string | null, state: string | null) => {
  if (gstin && state && STATE_CODES[state]) assert(gstin.startsWith(STATE_CODES[state]), `GSTIN ${gstin} does not belong to ${state} (state code ${STATE_CODES[state]}).`);
};

interface Award { projectName: string; clientPo: string; poDate: string; startDate: string; endDate: string; manager: string; projectType: string; retention: number; paymentTerms: string }

/** Budget heads from the approved estimate, so cost control starts from what was priced. */
function budgetFrom(estimate: Rec | null): Doc[] {
  if (!estimate) return [];
  const t = { Material: 0, Labour: 0, Subcontract: 0, Equipment: 0, Other: 0 };
  for (const l of estimate.lines ?? []) {
    const q = Number(l.qty) || 0;
    t.Material += q * (l.material || 0) * (1 + (l.wastage || 0) / 100); t.Labour += q * (l.labour || 0); t.Equipment += q * (l.equipment || 0); t.Subcontract += q * (l.subcontract || 0);
    t.Other += q * (l.cost || 0) * ((l.overhead || 0) / 100);
  }
  const code: Doc = { Material: 'MAT', Labour: 'LAB', Subcontract: 'SUB', Equipment: 'EQP', Other: 'OVH' };
  return Object.entries(t).filter(([, v]) => v > 0).map(([head, v]) => ({ id: newId(), code: code[head], name: head === 'Other' ? 'Overheads' : head, head, budget: r2(v) }));
}

/** Creates the project from an awarded contract and freezes the awarded BOQ. */
export async function makeProject(ctx: Ctx, contract: Rec, o: { name: string; manager: string; projectType: string }) {
  const estimate = contract.estimate ? await c(ctx, 'boqs').findOne({ _id: contract.estimate }, S(ctx)) : null;
  const p = await insert(ctx, 'projects', {
    name: o.name, manager: o.manager, projectType: o.projectType, client: contract.client, property: contract.property, contract: contract._id, startDate: contract.startDate, endDate: contract.endDate,
    contractValue: contract.value, costCodes: budgetFrom(estimate), budget: 0, progress: 0, team: [], boqFrozenAt: new Date().toISOString(),
    boq: (contract.boq ?? []).map((l: Doc) => ({ id: newId(), itemNo: l.itemNo, description: l.description, unit: l.unit, qty: l.qty, rate: l.rate, amount: l.amount, earnedQty: 0, certifiedQty: 0, billedQty: 0 })),
  }, { note: `Created from contract ${contract.no}` });
  await notify(ctx, { users: [o.manager], title: `You are the project manager of ${p.no}`, body: p.name, entity: 'projects', docId: p._id });
  return p;
}

async function award(ctx: Ctx, src: { client: string; property: string | null; title: string; lines: Doc[]; discount: number; gst: number; refs: Doc; opportunity: string | null }, i: Award) {
  range(i.startDate, i.endDate);
  const f = 1 - (src.discount || 0) / 100;
  const boq = src.lines.map((l, n) => ({ id: newId(), itemNo: l.itemNo || String(n + 1), description: l.description, spec: l.spec, unit: l.unit, qty: l.qty, rate: r2(l.rate * f), amount: r2(r2(l.rate * f) * l.qty) }));
  const contract = await insert(ctx, 'contracts', {
    title: i.projectName, client: src.client, property: src.property, scope: src.title, clientPo: i.clientPo, poDate: i.poDate, startDate: i.startDate, endDate: i.endDate,
    value: r2(sum(boq, (l) => l.amount)), gst: src.gst, retention: i.retention, paymentTerms: i.paymentTerms, boq, opportunity: src.opportunity, ...src.refs, projectCreated: true,
  }, { status: 'Active', note: `Awarded against ${i.clientPo}` });
  const project = await makeProject(ctx, contract, { name: i.projectName, manager: i.manager, projectType: i.projectType });
  if (src.opportunity) await patch(ctx, 'opportunities', src.opportunity, {}, { status: 'Won', action: 'Won', note: `Contract ${contract.no}` });
  await notify(ctx, { roles: ['accounts', 'purchase', 'director'], title: `New project ${project.no} awarded`, body: project.name, entity: 'projects', docId: project._id });
  return { redirect: `/e/projects/${project._id}`, message: `Contract ${contract.no} and project ${project.no} created. The awarded BOQ is frozen.` };
}
const mainGst = (lines: Doc[]) => (lines.length ? Number(lines[0].gst ?? 18) : 18);

export const commercialHooks: Record<string, Hooks> = {
  leads: {
    actions: {
      convert: async (ctx, d, i) => {
        const client = i.existingClient ? await load(ctx, 'clients', i.existingClient) : await insert(ctx, 'clients', { name: d.clientName, contactName: d.contactName, phone: d.phone, email: d.email, billingAddress: d.location, lead: d._id, owner: d.owner }, { note: `From lead ${d.no}` });
        const property = await insert(ctx, 'properties', { name: i.propertyName || d.location, client: client._id, address: d.location, contacts: [{ name: d.contactName, phone: d.phone, email: d.email }] }, { note: `From lead ${d.no}` });
        const opp = await insert(ctx, 'opportunities', { title: `${d.clientName} – ${d.businessType}`, businessType: d.businessType, client: client._id, property: property._id, value: d.expectedValue, owner: d.owner ?? ctx.user.id, scope: d.requirement, lead: d._id }, { note: `From lead ${d.no}` });
        // Correspondence follows the client without losing its link to the lead.
        await c(ctx, 'communications').updateMany({ relatedId: d._id }, { $set: { client: client._id } }, S(ctx));
        Object.assign(d, { client: client._id, property: property._id, opportunity: opp._id });
        return { redirect: `/e/opportunities/${opp._id}`, message: `Client ${client.no}, property ${property.no} and opportunity ${opp.no} created` };
      },
    },
  },
  clients: {
    beforeSave: async (ctx, d) => {
      checkGstin(d.gstin, d.state);
      if (d.gstin) { const o = await c(ctx, 'clients').findOne({ gstin: d.gstin, _id: { $ne: d._id } }, S(ctx)); assert(!o, `GSTIN already belongs to ${o?.no} ${o?.name}.`); }
    },
    actions: { verify: async (_ctx, d) => { assert(d.billingAddress && d.phone && d.state, 'Complete billing address, state and phone before verification.'); checkGstin(d.gstin, d.state); } },
  },
  followUps: {
    beforeSave: async (ctx, d) => {
      assert(d.lead || d.client || d.opportunity || d.tender || d.quotation, 'Link the follow-up to a lead, client, opportunity, tender or quotation.');
      if (!d.client) for (const [k, e] of [['opportunity', 'opportunities'], ['quotation', 'quotations'], ['tender', 'tenders'], ['lead', 'leads']]) if (d[k]) { d.client = (await load(ctx, e, d[k])).client ?? null; if (d.client) break; }
    },
    actions: { done: async (ctx, d, i) => { if (d.lead) await insert(ctx, 'communications', { channel: ['Call', 'WhatsApp', 'Email', 'Meeting', 'Site Visit'].includes(d.channel) ? d.channel : 'Note', direction: 'Outgoing', summary: i.outcome, client: d.client, relatedEntity: 'leads', relatedId: d.lead, assignedTo: d.owner }, { status: 'Closed' }); } },
  },
  opportunities: {
    actions: {
      toTender: async (ctx, d, i) => { const cl = await load(ctx, 'clients', d.client); const t = await insert(ctx, 'tenders', { title: d.title, organisation: cl.name, client: d.client, nit: i.nit, deadline: i.deadline, estimatedValue: d.value, owner: d.owner, opportunity: d._id }); return { redirect: `/e/tenders/${t._id}`, message: `Tender ${t.no} created` }; },
      toEstimate: async (ctx, d) => { const b = await insert(ctx, 'boqs', { title: d.title, client: d.client, opportunity: d._id, scenario: 'Base' }); return { redirect: `/e/boqs/${b._id}`, message: `Estimate ${b.no} created` }; },
      toAmc: async (ctx, d) => { const a = await insert(ctx, 'amcs', { title: d.title, client: d.client, property: d.property, price: d.value, inclusions: d.scope, opportunity: d._id }); return { redirect: `/e/amcs/${a._id}`, message: `AMC proposal ${a.no} created. Add covered assets, SLA and dates.` }; },
      toAgreement: async (ctx, d) => { const a = await insert(ctx, 'agreements', { title: d.title, client: d.client, property: d.property, scope: d.scope }); return { redirect: `/e/agreements/${a._id}`, message: `Service agreement ${a.no} created. Add the rate card and SLA.` }; },
    },
  },
  contracts: {
    beforeSave: (_ctx, d) => {
      range(d.startDate, d.endDate);
      if (d.boq?.length && d.value) { const t = r2(sum(d.boq, (l: Doc) => (l.qty || 0) * (l.rate || 0))); assert(Math.abs(t - d.value) < 1, `Contract value must equal the BOQ total (₹${t}).`); }
    },
    actions: {
      createProject: async (ctx, d, i) => { const p = await makeProject(ctx, d, i as any); d.projectCreated = true; return { redirect: `/e/projects/${p._id}`, message: `Project ${p.no} created` }; },
      complete: async (ctx, d) => { const open = await find(ctx, 'projects', { contract: d._id, status: { $ne: 'Closed' } }); assert(!open.length, `Close project ${open[0]?.no} first.`); },
    },
  },
  communications: {
    beforeSave: async (ctx, d, prev) => {
      d.at ||= new Date().toISOString();
      if (prev) { d.relatedEntity = prev.relatedEntity; d.relatedId = prev.relatedId; d.relatedNo = prev.relatedNo; return; }
      if (d.relatedId) {
        const e = getEntity(String(d.relatedEntity)) ?? bad('Unknown related record');
        assert(can(ctx.user.role, ctx.settings, e, 'view'), 'You cannot access the related record.', 403);
        const r = await getDoc(ctx, e, d.relatedId);
        d.relatedNo = r.no; d.client ??= e.key === 'clients' ? r._id : r.client ?? null;
      } else d.relatedEntity = null;
      d.assignedTo ??= ctx.user.id === 'system' ? null : ctx.user.id;
    },
    afterCreate: async (ctx, d) => {
      if (d.relatedEntity === 'leads') {
        const l = await load(ctx, 'leads', d.relatedId);
        await patch(ctx, 'leads', l._id, { ...(d.nextDate ? { followUpDate: d.nextDate } : {}), ...(d.nextAction ? { nextAction: d.nextAction } : {}) }, l.status === 'New' && d.direction === 'Outgoing' && d.channel !== 'Note' ? { status: 'Contacted', action: 'Contacted', note: d.summary } : {});
      }
      if (d.nextDate) {
        const link: Doc = { leads: 'lead', opportunities: 'opportunity', tenders: 'tender', quotations: 'quotation' }, k = link[d.relatedEntity];
        if (k || d.client) await insert(ctx, 'followUps', { action: d.nextAction || `Follow up on ${d.relatedNo ?? 'conversation'}`, channel: d.channel === 'Note' ? 'Call' : d.channel, dueDate: d.nextDate, owner: d.assignedTo, client: d.client, ...(k ? { [k]: d.relatedId } : {}) });
      }
    },
  },
  tenders: {
    beforeSave: (_ctx, d) => { if (d.publishDate && d.deadline) assert(d.deadline.slice(0, 10) >= d.publishDate, 'Submission deadline cannot be before the publish date.'); if (d.openingDate && d.deadline) assert(d.openingDate >= d.deadline, 'Bid opening cannot be before the submission deadline.'); },
    actions: {
      submit: async (ctx, d) => {
        const miss = (d.checklist ?? []).filter((x: Doc) => x.required && !x.ready).map((x: Doc) => x.document);
        assert(!miss.length, `Mandatory documents are not ready: ${miss.join(', ')}.`);
        const open = await c(ctx, 'deviations').countDocuments({ tender: d._id, status: 'Open' }, S(ctx));
        assert(!open, `${open} compliance / deviation item(s) are still open.`);
        assert(await c(ctx, 'boqs').countDocuments({ tender: d._id, status: { $in: ['Submitted', 'Approved'] } }, S(ctx)), 'Prepare and submit a BOQ / estimate for this tender first.');
      },
      submitBid: (_ctx, d) => { d.submittedAt = new Date().toISOString(); return Promise.resolve(); },
      award: async (ctx, d, i) => {
        assert(d.client, 'Link the tender to a client before recording the award.');
        const b = await load(ctx, 'boqs', d.submittedBoq, 'Submitted BOQ');
        return award(ctx, { client: d.client, property: null, title: d.title, lines: b.lines, discount: b.discount, gst: mainGst(b.lines), refs: { tender: d._id, estimate: b._id }, opportunity: d.opportunity }, i as any);
      },
      lose: async (ctx, d) => { if (d.opportunity) await patch(ctx, 'opportunities', d.opportunity, {}, { status: 'Lost', action: 'Lost', note: `Tender ${d.no} lost` }); },
    },
  },
  boqs: {
    beforeSave: async (ctx, d) => {
      if (!d.client && (d.tender || d.opportunity)) d.client = (await load(ctx, d.tender ? 'tenders' : 'opportunities', d.tender ?? d.opportunity)).client ?? null;
      for (const l of d.lines ?? []) if (l.rateItem && !['material', 'labour', 'equipment', 'subcontract'].some((k) => l[k])) {
        const r = await load(ctx, 'rateItems', l.rateItem);
        for (const k of ['material', 'wastage', 'labour', 'equipment', 'subcontract', 'overhead', 'margin', 'gst']) l[k] = r[k];
      }
    },
    actions: {
      submit: async (_ctx, d) => { assert(d.total > 0, 'Add rates to the BOQ before submitting.'); },
      copyScenario: async (ctx, d, i) => {
        const n = await insert(ctx, 'boqs', { title: d.title, scenario: i.scenario, tender: d.tender, opportunity: d.opportunity, client: d.client, discount: i.discount ?? 0, notes: d.notes, lines: d.lines.map((l: Doc) => ({ ...l, id: newId() })) }, { note: `Scenario copied from ${d.no}` });
        return { redirect: `/e/boqs/${n._id}`, message: `Scenario ${n.no} created` };
      },
      toQuotation: async (ctx, d) => {
        assert(d.client, 'Link the estimate to a client first (through its tender or opportunity).');
        const opp = d.opportunity ? await load(ctx, 'opportunities', d.opportunity) : null;
        const q = await insert(ctx, 'quotations', { title: d.title, client: d.client, property: opp?.property ?? null, estimate: d._id, opportunity: d.opportunity, date: today(), validUntil: addDays(today(), 30), discount: d.discount, terms: 'Prices are valid for 30 days. GST extra as shown.', lines: d.lines.map((l: Doc, n: number) => ({ itemNo: l.itemNo || String(n + 1), description: l.description, spec: l.spec, make: l.make, unit: l.unit, qty: l.qty, rate: l.rate, gst: l.gst })) }, { note: `From estimate ${d.no}` });
        return { redirect: `/e/quotations/${q._id}`, message: `Quotation ${q.no} created` };
      },
    },
  },
  quotations: {
    beforeSave: (_ctx, d) => { if (d.date && d.validUntil) assert(d.validUntil >= d.date, 'Validity cannot end before the quotation date.'); },
    actions: {
      send: async (ctx, d) => {
        assert(d.validUntil >= today(), 'This quotation has already expired. Create a revision with a new validity.');
        await insert(ctx, 'followUps', { action: `Follow up on quotation ${d.no}`, channel: 'Call', dueDate: addDays(today(), 3), owner: d.createdBy, client: d.client, quotation: d._id });
      },
      accept: async (ctx, d, i) => {
        const est = d.estimate ? await load(ctx, 'boqs', d.estimate) : null;
        return award(ctx, { client: d.client, property: d.property, title: d.title, lines: d.lines, discount: d.discount, gst: mainGst(d.lines), refs: { quotation: d._id, estimate: est?._id ?? null }, opportunity: d.opportunity }, i as any);
      },
    },
  },
};
void addMonths;
