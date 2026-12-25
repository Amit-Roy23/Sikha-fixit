import type { Doc } from '@/config/types';
import { addDays, r2, r3, sum, today } from '@/lib/format';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert } from '../errors';
import { find, insert, load, notify, patch, type Hooks } from '../engine';
import { move, post, reverse } from '../ledger';
import { checkGstin } from './commercial';

const uniqueItems = (lines: Doc[] = []) => { const s = new Set(); for (const l of lines) { assert(!s.has(l.item), 'Each item can appear only once. Combine the quantities.'); s.add(l.item); } };
const job = (d: Doc) => d.project || d.workOrder || d.ticket;
/** Project of a request: direct, never guessed. */
async function setMr(ctx: Ctx, id: string | null, key: 'orderedQty' | 'issuedQty', lines: Doc[], sign: 1 | -1) {
  if (!id) return;
  const mr = await load(ctx, 'materialRequests', id);
  for (const l of lines) { const m = mr.lines.find((x: Doc) => x.item === l.item); if (m) m[key] = Math.max(0, r3((m[key] || 0) + sign * l.qty)); }
  const done = mr.lines.every((m: Doc) => (m.issuedQty || 0) >= m.qty - 0.0005);
  await patch(ctx, 'materialRequests', id, { lines: mr.lines }, done && mr.status === 'Approved' ? { status: 'Closed', action: 'Fully issued' } : !done && mr.status === 'Closed' && key === 'issuedQty' && sign < 0 ? { status: 'Approved', action: 'Issue reversed' } : {});
}
const itemName = async (ctx: Ctx, id: string) => (await load(ctx, 'items', id)).name;

async function checkPoQty(ctx: Ctx, d: Rec) {
  const mr = await load(ctx, 'materialRequests', d.materialRequest, 'Material request');
  assert(['Approved', 'Closed'].includes(mr.status), `Material request ${mr.no} is not approved.`);
  const old = d.revisionOf ? await load(ctx, 'purchaseOrders', d.revisionOf) : null;
  for (const l of d.lines) {
    const m = mr.lines.find((x: Doc) => x.item === l.item);
    assert(m, `${await itemName(ctx, l.item)} is not on material request ${mr.no}.`);
    const already = r3((m.orderedQty || 0) - (old?.lines.find((x: Doc) => x.item === l.item)?.qty ?? 0));
    assert(already + l.qty <= m.qty + 0.0005, `${await itemName(ctx, l.item)}: ${l.qty} ordered, but only ${r3(m.qty - already)} is left on ${mr.no}.`);
  }
}
async function poStatus(ctx: Ctx, po: Rec) {
  const all = po.lines.every((l: Doc) => (l.receivedQty || 0) >= l.qty - 0.0005), any = po.lines.some((l: Doc) => l.receivedQty > 0);
  const status = all ? 'Received' : any ? 'Partially Received' : 'Sent';
  await patch(ctx, 'purchaseOrders', po._id, { lines: po.lines }, status !== po.status ? { status, action: 'Goods receipt' } : {});
}
/** Net quantity issued to a job, so a return can never exceed it. */
async function netIssued(ctx: Ctx, item: string, d: Rec) {
  const match: Doc = { item, kind: { $in: ['Issue', 'Return', 'Reversal of Issue', 'Reversal of Return', 'Work order issue'] } };
  if (d.workOrder) match.workOrder = d.workOrder; else if (d.project) match.project = d.project; else if (d.ticket) match.ticket = d.ticket; else match.instruction = d.instruction;
  const r = await c(ctx, 'stockLedger').aggregate([{ $match: match }, { $group: { _id: null, q: { $sum: '$qty' } } }], S(ctx)).toArray();
  return r3(-(r[0]?.q ?? 0));
}

export const purchaseHooks: Record<string, Hooks> = {
  vendors: {
    beforeSave: async (ctx, d) => {
      checkGstin(d.gstin, d.state);
      if (d.gstin) { const o = await c(ctx, 'vendors').findOne({ gstin: d.gstin, _id: { $ne: d._id } }, S(ctx)); assert(!o, `GSTIN already belongs to ${o?.no} ${o?.name}.`); }
      if (d.gstin && d.pan) assert(d.gstin.slice(2, 12) === d.pan, 'PAN does not match the GSTIN.');
    },
    actions: { submit: async (_ctx, d) => { const old = (d.docs ?? []).filter((x: Doc) => x.validUntil && x.validUntil < today()).map((x: Doc) => x.name); assert(!old.length, `Expired document(s): ${old.join(', ')}.`); } },
  },
  materialRequests: {
    beforeSave: async (_ctx, d) => { assert(job(d) || d.instruction, 'Link the request to a project, work order, service ticket or approved instruction.'); uniqueItems(d.lines); },
    actions: {
      toRfq: async (ctx, d, i) => {
        const lines = d.lines.map((l: Doc) => ({ item: l.item, qty: r3(l.qty - Math.max(l.orderedQty || 0, l.issuedQty || 0)) })).filter((l: Doc) => l.qty > 0);
        assert(lines.length, 'Everything on this request is already ordered or issued.');
        const r = await insert(ctx, 'rfqs', { subject: d.purpose, materialRequest: d._id, project: d.project, vendors: i.vendors, dueDate: i.dueDate, lines });
        return { redirect: `/e/rfqs/${r._id}`, message: `RFQ ${r.no} created` };
      },
      toPo: async (ctx, d, i, remarks) => {
        const lines: Doc[] = [];
        for (const l of d.lines) { const qty = r3(l.qty - Math.max(l.orderedQty || 0, l.issuedQty || 0)); if (qty > 0) { const it = await load(ctx, 'items', l.item); lines.push({ item: l.item, qty, rate: it.stdRate ?? 0, gst: it.gst ?? 18 }); } }
        assert(lines.length, 'Everything on this request is already ordered or issued.');
        const p = await insert(ctx, 'purchaseOrders', { subject: d.purpose, vendor: i.vendor, materialRequest: d._id, project: d.project, store: d.store, date: today(), deliveryDate: d.requiredBy, lines, justification: remarks });
        return { redirect: `/e/purchaseOrders/${p._id}/edit`, message: `Purchase order ${p.no} drafted` };
      },
      issue: async (ctx, d, i) => {
        const lines: Doc[] = [];
        for (const l of d.lines) { const want = r3(l.qty - (l.issuedQty || 0)), b = await c(ctx, 'stockBalances').findOne({ _id: `${i.store}:${l.item}` }, S(ctx)), qty = Math.min(want, b?.qty ?? 0); if (qty > 0) lines.push({ item: l.item, qty: r3(qty) }); }
        assert(lines.length, 'None of the pending items is in stock at this store.');
        const t = await insert(ctx, 'stockTxns', { txnType: 'Issue', date: today(), store: i.store, materialRequest: d._id, project: d.project, workOrder: d.workOrder, ticket: d.ticket, instruction: d.instruction, lines });
        return { redirect: `/e/stockTxns/${t._id}`, message: `Issue slip ${t.no} drafted. Check the quantities and post it.` };
      },
    },
  },
  rfqs: {
    beforeSave: async (ctx, d) => {
      uniqueItems(d.lines);
      if (!d.materialRequest) return;
      const mr = await load(ctx, 'materialRequests', d.materialRequest); d.project = mr.project;
      for (const l of d.lines ?? []) assert(mr.lines.some((m: Doc) => m.item === l.item), `${await itemName(ctx, l.item)} is not on ${mr.no}.`);
    },
    actions: {
      send: async (_ctx, d) => { assert(d.dueDate >= today(), 'The quote due date has passed.'); },
      award: async (ctx, d, i) => {
        const quotes = await find(ctx, 'vendorQuotes', { rfq: d._id, status: 'Received' }), q = quotes.find((x) => x.vendor === i.vendor);
        assert(q, 'This vendor has not quoted yet. Record the vendor quote first.');
        const low = Math.min(...quotes.map((x) => x.total));
        assert(i.awardReason || (q.total <= low && quotes.length >= 2), quotes.length < 2 ? 'Only one quote was received. Enter a justification.' : 'This is not the lowest quote. Enter a justification.');
        const mr = await load(ctx, 'materialRequests', d.materialRequest);
        const p = await insert(ctx, 'purchaseOrders', { subject: d.subject, vendor: i.vendor, materialRequest: d.materialRequest, rfq: d._id, project: d.project, store: mr.store, date: today(), deliveryDate: addDays(today(), q.deliveryDays || 0), freight: q.freight, paymentTerms: q.paymentTerms, terms: d.terms, justification: i.awardReason || 'Lowest quote', lines: q.lines.map((l: Doc) => ({ item: l.item, qty: l.qty, rate: l.rate, gst: l.gst })) }, { note: `From ${d.no} / ${q.no}` });
        Object.assign(d, { awardedVendor: i.vendor, awardReason: i.awardReason || 'Lowest quote', purchaseOrder: p._id });
        return { redirect: `/e/purchaseOrders/${p._id}`, message: `Purchase order ${p.no} drafted` };
      },
    },
  },
  vendorQuotes: {
    beforeSave: async (ctx, d) => {
      const r = await load(ctx, 'rfqs', d.rfq); uniqueItems(d.lines);
      assert(r.vendors.includes(d.vendor), 'This vendor was not invited to the RFQ.');
      assert(!(await c(ctx, 'vendorQuotes').findOne({ rfq: d.rfq, vendor: d.vendor, status: 'Received', _id: { $ne: d._id } }, S(ctx))), 'A quote from this vendor is already recorded. Withdraw it first.');
      // Same scope for everyone, so totals can be compared.
      for (const l of r.lines) assert(d.lines.some((x: Doc) => x.item === l.item && x.qty === l.qty), `Quote ${l.qty} of ${await itemName(ctx, l.item)}, as asked in the RFQ.`);
      assert(d.lines.length === r.lines.length, 'The quote has items that are not in the RFQ.');
    },
  },
  purchaseOrders: {
    beforeSave: async (ctx, d) => { uniqueItems(d.lines); if (d.date && d.deliveryDate) assert(d.deliveryDate >= d.date, 'Delivery date cannot be before the PO date.'); if (d.materialRequest) { const mr = await load(ctx, 'materialRequests', d.materialRequest); d.project = mr.project ?? d.project; } },
    actions: {
      submit: async (ctx, d) => { await checkPoQty(ctx, d); assert(d.total > 0, 'Enter the rates first.'); },
      approve: async (ctx, d) => {
        await checkPoQty(ctx, d);
        if (d.revisionOf) { const old = await load(ctx, 'purchaseOrders', d.revisionOf); assert(!old.lines.some((l: Doc) => l.receivedQty > 0), `${old.no} already has receipts.`); await setMr(ctx, d.materialRequest, 'orderedQty', old.lines, -1); }
        await setMr(ctx, d.materialRequest, 'orderedQty', d.lines, 1);
        await notify(ctx, { roles: ['store'], title: `Delivery expected: ${d.no}`, body: `${d.subject} by ${d.deliveryDate}`, entity: 'purchaseOrders', docId: d._id });
      },
      cancel: async (ctx, d) => { if (['Approved', 'Sent'].includes(d.status)) await setMr(ctx, d.materialRequest, 'orderedQty', d.lines, -1); },
      close: async (ctx, d) => { const short = d.lines.map((l: Doc) => ({ item: l.item, qty: r3(l.qty - (l.receivedQty || 0)) })).filter((l: Doc) => l.qty > 0); await setMr(ctx, d.materialRequest, 'orderedQty', short, -1); },
      receive: async (ctx, d, i) => {
        const g = await insert(ctx, 'grns', { purchaseOrder: d._id, store: d.store, challan: i.challan, date: i.date, lines: d.lines.map((l: Doc) => ({ item: l.item, received: r3(l.qty - (l.receivedQty || 0)), rejected: 0 })).filter((l: Doc) => l.received > 0) });
        return { redirect: `/e/grns/${g._id}/edit`, message: `${g.no} drafted with the pending quantities. Correct them to what arrived.` };
      },
      bill: async (ctx, d, i) => {
        const v = await load(ctx, 'vendors', d.vendor), lines = d.lines.map((l: Doc) => ({ item: l.item, qty: r3((l.receivedQty || 0) - (l.billedQty || 0)), rate: l.rate, gst: l.gst })).filter((l: Doc) => l.qty > 0);
        assert(lines.length, 'All received quantities are already billed.');
        const first = !d.lines.some((l: Doc) => l.billedQty > 0);
        const b = await insert(ctx, 'vendorBills', { vendor: d.vendor, purchaseOrder: d._id, billNo: i.billNo, date: i.date, dueDate: addDays(i.date, v.creditDays ?? 30), project: d.project, lines, freight: first ? d.freight : 0, tds: v.tds ?? 0 });
        return { redirect: `/e/vendorBills/${b._id}`, message: `Vendor bill ${b.no} drafted from received quantities` };
      },
    },
  },
  grns: {
    beforeSave: async (ctx, d) => {
      const po = await load(ctx, 'purchaseOrders', d.purchaseOrder); d.vendor = po.vendor; d.project = po.project; uniqueItems(d.lines);
      assert(!d.date || d.date <= today(), 'Receipt date cannot be in the future.');
      for (const l of d.lines ?? []) {
        const p = po.lines.find((x: Doc) => x.item === l.item), name = await itemName(ctx, l.item); assert(p, `${name} is not on ${po.no}.`);
        assert((l.rejected || 0) <= l.received, `${name}: rejected quantity is more than received.`);
        assert(l.received - (l.rejected || 0) <= p.qty - (p.receivedQty || 0) + 0.0005, `${name}: accepted quantity is more than the ${r3(p.qty - (p.receivedQty || 0))} still pending on ${po.no}.`);
        if (l.rejected > 0) assert(l.remark, `${name}: add a quality remark for the rejected quantity.`);
      }
    },
    actions: {
      post: async (ctx, d) => {
        const po = await load(ctx, 'purchaseOrders', d.purchaseOrder); let value = 0;
        assert(['Sent', 'Partially Received'].includes(po.status), `${po.no} is ${po.status}.`);
        assert(d.lines.some((l: Doc) => l.accepted > 0), 'No accepted quantity to post.');
        for (const l of d.lines.filter((x: Doc) => x.accepted > 0)) {
          const p = po.lines.find((x: Doc) => x.item === l.item);
          assert(l.accepted <= p.qty - (p.receivedQty || 0) + 0.0005, `${await itemName(ctx, l.item)}: more than the pending order quantity.`);
          p.receivedQty = r3((p.receivedQty || 0) + l.accepted);
          value += await move(ctx, { store: d.store, item: l.item, qty: l.accepted, rate: p.rate, kind: 'Receipt', entity: 'grns', docId: d._id, no: d.no, date: d.date, project: d.project, request: po.materialRequest });
        }
        await poStatus(ctx, po);
        await post(ctx, { date: d.date, entity: 'grns', docId: d._id, no: d.no, narration: `Goods received against ${po.no}`, lines: [{ account: '1300', debit: r2(value) }, { account: '2160', credit: r2(value), party: d.vendor, partyType: 'vendor' }] });
        d.value = r2(value);
      },
      reverse: async (ctx, d, _i, remarks) => {
        const po = await load(ctx, 'purchaseOrders', d.purchaseOrder); let value = 0;
        assert(po.status !== 'Closed', `${po.no} is closed.`);
        for (const l of d.lines.filter((x: Doc) => x.accepted > 0)) {
          const p = po.lines.find((x: Doc) => x.item === l.item);
          assert((p.receivedQty || 0) - l.accepted >= (p.billedQty || 0) - 0.0005, `${await itemName(ctx, l.item)} is already billed by the vendor.`);
          p.receivedQty = r3(p.receivedQty - l.accepted);
          value += await move(ctx, { store: d.store, item: l.item, qty: -l.accepted, value: r2(l.accepted * p.rate), kind: 'Reversal of Receipt', entity: 'grns', docId: d._id, no: d.no, date: today(), project: d.project });
        }
        await poStatus(ctx, po); await reverse(ctx, 'grns', d._id, remarks);
        const diff = r2(d.value - value); // average cost moved since the receipt
        if (diff) await post(ctx, { date: today(), entity: 'grns', docId: d._id, no: d.no, narration: `Valuation difference on reversal of ${d.no}`, lines: [{ account: '1300', debit: diff }, { account: '5900', credit: diff }] });
      },
    },
  },
  stockTxns: {
    beforeSave: async (ctx, d) => {
      uniqueItems(d.lines);
      if (d.materialRequest) {
        const mr = await load(ctx, 'materialRequests', d.materialRequest);
        assert(['Approved', 'Closed'].includes(mr.status), `${mr.no} is not approved.`);
        for (const k of ['project', 'workOrder', 'ticket']) { if (d[k] && mr[k]) assert(d[k] === mr[k], `${mr.no} belongs to a different ${k}.`); d[k] ??= mr[k]; }
        d.instruction ??= mr.instruction;
      }
      assert(job(d) || d.instruction, 'Link this transaction to a material request, project, work order, ticket or approved instruction.');
      if (d.txnType === 'Transfer') { assert(d.toStore, 'Choose the store to transfer to.'); assert(d.toStore !== d.store, 'Choose two different stores.'); } else d.toStore = null;
      assert(!d.date || d.date <= today(), 'Date cannot be in the future.');
    },
    actions: {
      post: async (ctx, d) => {
        let value = 0; const costs: Doc = {};
        const m = { entity: 'stockTxns', docId: d._id, no: d.no, date: d.date, project: d.project, workOrder: d.workOrder, ticket: d.ticket, request: d.materialRequest, instruction: d.instruction };
        if (d.materialRequest && d.txnType === 'Issue') {
          const mr = await load(ctx, 'materialRequests', d.materialRequest);
          for (const l of d.lines) { const r = mr.lines.find((x: Doc) => x.item === l.item), name = await itemName(ctx, l.item); assert(r, `${name} is not on ${mr.no}.`); assert(l.qty <= r.qty - (r.issuedQty || 0) + 0.0005, `${name}: only ${r3(r.qty - (r.issuedQty || 0))} is left on ${mr.no}.`); }
          await setMr(ctx, d.materialRequest, 'issuedQty', d.lines, 1);
        }
        for (const l of d.lines) {
          let v = 0;
          if (d.txnType === 'Issue') v = await move(ctx, { ...m, store: d.store, item: l.item, qty: -l.qty, kind: 'Issue' });
          if (d.txnType === 'Return') { const n = await netIssued(ctx, l.item, d); assert(l.qty <= n + 0.0005, `${await itemName(ctx, l.item)}: only ${n} was issued to this job.`); v = await move(ctx, { ...m, store: d.store, item: l.item, qty: l.qty, kind: 'Return' }); }
          if (d.txnType === 'Transfer') { v = await move(ctx, { ...m, store: d.store, item: l.item, qty: -l.qty, kind: 'Transfer out' }); await move(ctx, { ...m, store: d.toStore, item: l.item, qty: l.qty, value: v, kind: 'Transfer in' }); }
          costs[l.item] = v; value += v;
        }
        d.costs = costs;
        if (d.txnType !== 'Transfer') {
          const s = d.txnType === 'Issue' ? 1 : -1;
          await post(ctx, { date: d.date, entity: 'stockTxns', docId: d._id, no: d.no, narration: `Material ${d.txnType.toLowerCase()} ${d.no}`, project: d.project, workOrder: d.workOrder, lines: [{ account: '5100', debit: r2(s * value) }, { account: '1300', credit: r2(s * value) }] });
        }
      },
      reverse: async (ctx, d, _i, remarks) => {
        const m = { entity: 'stockTxns', docId: d._id, no: d.no, date: today(), project: d.project, workOrder: d.workOrder, ticket: d.ticket, instruction: d.instruction }; let diff = 0;
        for (const l of d.lines) {
          const v = d.costs[l.item];
          if (d.txnType === 'Issue') await move(ctx, { ...m, store: d.store, item: l.item, qty: l.qty, value: v, kind: 'Reversal of Issue' });
          if (d.txnType === 'Return') diff += v - (await move(ctx, { ...m, store: d.store, item: l.item, qty: -l.qty, value: v, kind: 'Reversal of Return' }));
          if (d.txnType === 'Transfer') { const out = await move(ctx, { ...m, store: d.toStore, item: l.item, qty: -l.qty, value: v, kind: 'Reversal of transfer in' }); await move(ctx, { ...m, store: d.store, item: l.item, qty: l.qty, value: out, kind: 'Reversal of transfer out' }); }
        }
        if (d.txnType === 'Issue') await setMr(ctx, d.materialRequest, 'issuedQty', d.lines, -1);
        await reverse(ctx, 'stockTxns', d._id, remarks);
        if (r2(diff)) await post(ctx, { date: today(), entity: 'stockTxns', docId: d._id, no: d.no, narration: `Valuation difference on reversal of ${d.no}`, lines: [{ account: '1300', debit: r2(diff) }, { account: '5900', credit: r2(diff) }] });
      },
    },
  },
  stockCounts: {
    beforeSave: async (ctx, d) => { uniqueItems(d.lines); assert(!d.date || d.date <= today(), 'Count date cannot be in the future.'); for (const l of d.lines ?? []) l.system = (await c(ctx, 'stockBalances').findOne({ _id: `${d.store}:${l.item}` }, S(ctx)))?.qty ?? 0; },
    actions: {
      submit: async (_ctx, d) => { assert(d.lines.every((l: Doc) => !l.variance || l.reason), 'Give a reason for every variance.'); },
      approve: async (ctx, d) => {
        let gain = 0;
        for (const l of d.lines.filter((x: Doc) => x.variance)) { const v = await move(ctx, { store: d.store, item: l.item, qty: l.variance, kind: 'Count adjustment', entity: 'stockCounts', docId: d._id, no: d.no, date: today(), instruction: d.reference }); gain += l.variance > 0 ? v : -v; }
        if (r2(gain)) await post(ctx, { date: today(), entity: 'stockCounts', docId: d._id, no: d.no, narration: `Stock count adjustment ${d.reference}`, lines: [{ account: '1300', debit: r2(gain) }, { account: '5900', credit: r2(gain) }] });
      },
    },
  },
};
void sum;
