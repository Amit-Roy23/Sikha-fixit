import type { Doc } from '@/config/types';
import { REVENUE_ACCOUNT } from '@/config/accounts';
import { addDays, r2, r3, sum, today } from '@/lib/format';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert } from '../errors';
import { find, insert, load, notify, patch, type Hooks } from '../engine';
import { balance, post, reverse } from '../ledger';
import { boqLine } from './projects';

const bank = (mode: string) => (mode === 'Cash' ? '1110' : '1100');
const past = (d: string | null, what: string) => assert(!d || d <= today(), `${what} cannot be in the future.`);
const paidStatus = (paid: number, due: number, open: string) => (paid <= 0 ? open : paid >= due - 0.005 ? 'Paid' : 'Partially Paid');
const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;

async function releaseRa(ctx: Ctx, d: Rec) { await c(ctx, 'measurements').updateMany({ raBill: d._id }, { $set: { raBill: null } }, S(ctx)); }

/** Vendor advances not tied to a subcontract, still open for adjustment. */
async function vendorAdvance(ctx: Ctx, vendor: string) {
  const tied = sum(await find(ctx, 'subcontracts', { vendor }), (s) => (s.advancePaid || 0) - (s.advanceRecovered || 0));
  return r2((await balance(ctx, '1400', { party: vendor })) - tied);
}
async function matchBill(ctx: Ctx, d: Rec) {
  if (!d.purchaseOrder) return null;
  const po = await load(ctx, 'purchaseOrders', d.purchaseOrder); assert(po.vendor === d.vendor, `${po.no} belongs to a different vendor.`);
  const seen = new Set();
  for (const l of d.lines) {
    const p = po.lines.find((x: Doc) => x.item === l.item); assert(l.item && p, `Every line must be an item of ${po.no}.`); assert(!seen.has(l.item), 'Each item can appear only once.'); seen.add(l.item);
    const it = await load(ctx, 'items', l.item), open = r3((p.receivedQty || 0) - (p.billedQty || 0));
    assert(l.qty <= open + 0.0005, `3-way match failed: ${it.name} billed ${l.qty}, but only ${open} is received and unbilled.`);
    assert(l.rate <= p.rate + 0.005, `3-way match failed: ${it.name} billed at ${fmt(l.rate)}, ordered at ${fmt(p.rate)}.`);
  }
  const freight = sum(await find(ctx, 'vendorBills', { purchaseOrder: po._id, active: true, _id: { $ne: d._id } }), (b) => b.freight);
  assert((d.freight || 0) + freight <= (po.freight || 0) + 0.005, `Freight is more than ordered on ${po.no}.`);
  return po;
}

const PAY: Record<string, { key: string; entity: string; account: string }> = {
  'Vendor bill': { key: 'vendorBill', entity: 'vendorBills', account: '2100' }, 'Subcontractor bill': { key: 'subBill', entity: 'subBills', account: '2100' },
  'Expense reimbursement': { key: 'expense', entity: 'expenses', account: '2180' }, Salary: { key: 'payroll', entity: 'payrolls', account: '2140' },
};
async function checkPayment(ctx: Ctx, d: Rec) {
  const p = PAY[d.payType];
  if (p) {
    d.vendor = p.account === '2100' ? d.vendor : null; d.subcontract = null; if (d.payType !== 'Expense reimbursement') d.employee = null;
    assert(d.payType === 'Salary' || (p.account === '2100' ? d.vendor : d.employee), `Choose the ${p.account === '2100' ? 'vendor' : 'employee'}.`);
    assert(d.allocations?.length, `Allocate the payment to at least one ${d.payType.toLowerCase()}.`);
    const seen = new Set();
    for (const a of d.allocations) {
      const id = a[p.key]; assert(id && ['vendorBill', 'subBill', 'expense', 'payroll'].every((k) => k === p.key || !a[k]), `Each allocation must name one ${p.key === 'payroll' ? 'payroll' : d.payType.toLowerCase()}.`);
      assert(!seen.has(id), 'The same document is allocated twice.'); seen.add(id);
      const t = await load(ctx, p.entity, id), due = p.key === 'expense' ? (t.status === 'Approved' ? t.total : 0) : t.balance;
      if (p.account === '2100') assert(t.vendor === d.vendor, `${t.no} belongs to a different vendor.`);
      if (p.key === 'expense') { assert(t.claimedBy === d.employee, `${t.no} was claimed by someone else.`); assert(a.amount === t.total, `${t.no} must be reimbursed in full (${fmt(t.total)}).`); }
      assert(a.amount <= due + 0.005, `${t.no}: only ${fmt(due)} is due.`);
    }
    return;
  }
  d.allocations = []; assert(d.amount > 0, 'Enter the payment amount.');
  if (d.payType === 'Statutory dues') { d.vendor = null; const due = -(await balance(ctx, '2150', {})); assert(d.amount <= due + 0.005, `Statutory dues payable are ${fmt(Math.max(0, r2(due)))}.`); return; }
  assert(d.vendor, 'Choose the vendor.');
  const s = d.subcontract ? await load(ctx, 'subcontracts', d.subcontract) : null;
  if (d.payType === 'Vendor advance') { if (s) { assert(s.status === 'Active', `${s.no} is not active.`); assert(d.amount <= (s.advance || 0) - (s.advancePaid || 0) + 0.005, `Advance left on ${s.no} is ${fmt(r2((s.advance || 0) - (s.advancePaid || 0)))}.`); } return; }
  assert(s, 'Choose the subcontract order for the retention release.');
  assert(['Completed'].includes(s.status), 'Retention is released after the subcontract is completed.');
  const held = r2(sum(await find(ctx, 'subBills', { subcontract: s._id, status: { $in: ['Approved', 'Partially Paid', 'Paid'] } }), (b) => b.retentionAmount) - (s.retentionReleased || 0));
  assert(d.amount <= held + 0.005, `Retention held on ${s.no} is ${fmt(held)}.`);
}
async function applyPayment(ctx: Ctx, d: Rec, sign: 1 | -1) {
  const p = PAY[d.payType];
  if (p) for (const a of d.allocations) {
    const t = await load(ctx, p.entity, a[p.key]);
    if (p.key === 'expense') { await patch(ctx, 'expenses', t._id, {}, { status: sign > 0 ? 'Paid' : 'Approved', action: sign > 0 ? 'Reimbursed' : 'Payment reversed', note: d.no }); continue; }
    const paid = r2((t.paid || 0) + sign * a.amount), due = p.key === 'payroll' ? t.netTotal : t.net;
    await patch(ctx, p.entity, t._id, { paid }, { status: paidStatus(paid, due, p.key === 'payroll' ? 'Posted' : 'Approved'), action: sign > 0 ? 'Payment' : 'Payment reversed', note: `${d.no}: ${fmt(a.amount)}` });
  }
  if (d.subcontract) { const s = await load(ctx, 'subcontracts', d.subcontract), k = d.payType === 'Vendor advance' ? 'advancePaid' : 'retentionReleased', v = r2((s[k] || 0) + sign * d.amount); if (k === 'advancePaid') assert(v >= (s.advanceRecovered || 0), 'Part of this advance was already recovered.'); await patch(ctx, 'subcontracts', s._id, { [k]: v }, { note: `${d.payType} ${d.no}` }); }
}

export const financeHooks: Record<string, Hooks> = {
  raBills: {
    beforeSave: async (ctx, d, prev) => {
      const p = await load(ctx, 'projects', d.project), k = await load(ctx, 'contracts', p.contract); past(d.date, 'Bill date');
      if (prev) assert(prev.project === d.project, 'The project cannot be changed on an existing bill.');
      const other = await c(ctx, 'raBills').findOne({ project: d.project, status: { $in: ['Draft', 'Submitted', 'Returned'] }, _id: { $ne: d._id } }, S(ctx)); assert(!other, `Finish ${other?.no} before starting another bill for this project.`);
      const ms = await find(ctx, 'measurements', { project: d.project, status: 'Verified', billable: true, raBill: { $in: [null, d._id] } }); assert(ms.length, 'There are no verified, billable measurements waiting to be billed.');
      const by: Record<string, number> = {}; for (const m of ms) by[m.boqLine] = r3((by[m.boqLine] ?? 0) + m.qty);
      d.lines = Object.entries(by).map(([id, qty]) => { const l = boqLine(p, id), previousQty = l.billedQty || 0; return { id, itemNo: l.itemNo, description: l.description, unit: l.unit, previousQty, qty, cumulativeQty: r3(previousQty + qty), rate: l.rate, amount: r2(qty * l.rate) }; });
      d.client = p.client; d.contract = p.contract; d.retention = k.retention || 0; d.gst = k.gst ?? 18; d.gross = r2(sum(d.lines, (l: Doc) => l.amount));
      d.retentionAmount = r2((d.gross * d.retention) / 100);
      const adv = Math.max(0, -(await balance(ctx, '2170', { party: p.client, project: p._id })));
      d.advanceRecoveryAmount = Math.min(d.billType === 'Final' ? r2(d.gross - d.retentionAmount) : r2((d.gross * (k.advanceRecovery || 0)) / 100), r2(adv));
      d.gstAmount = r2((d.gross * d.gst) / 100); d._pull = ms.map((m) => m._id);
    },
    afterCreate: async (ctx, d) => { await c(ctx, 'measurements').updateMany({ _id: { $in: d._pull } }, { $set: { raBill: d._id } }, S(ctx)); },
    afterUpdate: async (ctx, d) => { await c(ctx, 'measurements').updateMany({ _id: { $in: d._pull } }, { $set: { raBill: d._id } }, S(ctx)); },
    actions: {
      approve: async (ctx, d) => {
        const p = await load(ctx, 'projects', d.project), cl = await load(ctx, 'clients', d.client);
        for (const l of d.lines) { const b = boqLine(p, l.id); b.billedQty = r3((b.billedQty || 0) + l.qty); }
        await patch(ctx, 'projects', p._id, { boq: p.boq });
        for (const m of await find(ctx, 'measurements', { raBill: d._id })) await patch(ctx, 'measurements', m._id, {}, { status: 'Billed', action: 'Billed', note: d.no });
        const inv = await insert(ctx, 'invoices', { subject: `${d.title} – ${p.name}`, source: 'Construction', client: d.client, property: p.property, project: p._id, raBill: d._id, date: today(), dueDate: addDays(today(), cl.creditDays ?? 30), terms: ctx.settings.company.invoiceTerms, retentionAmount: d.retentionAmount, advanceAdjusted: d.advanceRecoveryAmount, lines: d.lines.map((l: Doc) => ({ description: `${l.itemNo ? l.itemNo + ' ' : ''}${l.description}`, hsn: '9954', unit: l.unit, qty: l.qty, rate: l.rate, gst: d.gst })) }, { status: 'Approved', note: `From certified ${d.no}` });
        d.invoice = inv._id; await notify(ctx, { roles: ['accounts'], title: `Invoice ${inv.no} is ready to post`, body: inv.subject, entity: 'invoices', docId: inv._id });
        return { message: `Certified. Invoice ${inv.no} is ready for accounts to post.` };
      },
      cancel: releaseRa, reject: releaseRa,
    },
  },
  invoices: {
    beforeSave: (_ctx, d) => { if (d.date && d.dueDate) assert(d.dueDate >= d.date, 'Due date cannot be before the invoice date.'); past(d.date, 'Invoice date'); if (d.source === 'Construction' && !d.raBill) assert(d.project, 'A construction invoice needs a project.'); if (d.source === 'AMC') assert(d.amc, 'An AMC invoice needs the AMC contract.'); if (d.source === 'Regular Maintenance') assert(d.workOrder || d.agreement, 'A maintenance invoice needs the work order or service agreement.'); },
    actions: {
      submit: async (_ctx, d) => { assert(d.total > 0, 'Invoice total must be more than zero.'); },
      post: async (ctx, d) => {
        const p = { party: d.client, partyType: 'client' as const };
        if (d.advanceAdjusted > 0) { const adv = -(await balance(ctx, '2170', { party: d.client, project: d.project })); assert(d.advanceAdjusted <= adv + 0.005, `Client advance available is ${fmt(r2(adv))}.`); }
        await post(ctx, { date: d.date, entity: 'invoices', docId: d._id, no: d.no, narration: d.subject, project: d.project, workOrder: d.workOrder, amc: d.amc, client: d.client, lines: [{ account: '1200', debit: d.receivable, ...p }, { account: '1210', debit: d.retentionAmount || 0, ...p }, { account: '2170', debit: d.advanceAdjusted || 0, ...p }, { account: REVENUE_ACCOUNT[d.source], credit: d.subTotal }, { account: '2120', credit: d.gstAmount }] });
        await notify(ctx, { client: d.client, property: d.property, title: `Invoice ${d.no}`, body: `${d.subject}: ${fmt(d.receivable)} due ${d.dueDate}`, entity: 'invoices', docId: d._id });
        if (d.receivable <= 0.005) return { status: 'Paid' };
      },
      cancel: async (ctx, d, _i, remarks) => {
        assert(!(d.paid > 0), 'This invoice has receipts. Reverse them first.');
        const pending = await c(ctx, 'receipts').findOne({ status: 'Draft', 'allocations.invoice': d._id }, S(ctx)); assert(!pending, `Receipt ${pending?.no} is allocated to this invoice.`);
        await reverse(ctx, 'invoices', d._id, remarks);
        for (const [k, e] of [['amc', 'amcs'], ['agreement', 'agreements']]) if (d[k]) { const a = await load(ctx, e, d[k]); const row = (a.billing ?? []).find((b: Doc) => b.invoice === d._id); if (row) { row.invoice = null; await patch(ctx, e, a._id, { billing: a.billing }, { note: `Invoice ${d.no} cancelled` }); } }
        if (d.workOrder) { const w = await load(ctx, 'workOrders', d.workOrder); if (w.invoice === d._id) await patch(ctx, 'workOrders', w._id, { invoice: null }, { note: `Invoice ${d.no} cancelled` }); }
        if (d.raBill) {
          const ra = await load(ctx, 'raBills', d.raBill), p = await load(ctx, 'projects', ra.project);
          const later = await c(ctx, 'raBills').findOne({ project: ra.project, active: true, _id: { $ne: ra._id }, createdAt: { $gt: ra.createdAt } }, S(ctx)); assert(!later, `Cancel the later bill ${later?.no} first, so cumulative quantities stay correct.`);
          for (const l of ra.lines) { const b = boqLine(p, l.id); b.billedQty = r3(b.billedQty - l.qty); }
          await patch(ctx, 'projects', p._id, { boq: p.boq });
          for (const m of await find(ctx, 'measurements', { raBill: ra._id })) await patch(ctx, 'measurements', m._id, { raBill: null }, { status: 'Verified', action: 'Bill cancelled', note: d.no });
          await patch(ctx, 'raBills', ra._id, {}, { status: 'Cancelled', action: 'Invoice cancelled', note: remarks });
        }
      },
    },
  },
  receipts: {
    beforeSave: (_ctx, d) => checkReceipt(d),
    actions: {
      post: async (ctx, d) => {
        checkReceipt(d); const total = r2(d.amount + (d.tds || 0)), p = { party: d.client, partyType: 'client' as const };
        let project = d.project;
        if (d.receiptType === 'Against invoice') { await applyReceipt(ctx, d, 1); const inv = await find(ctx, 'invoices', { _id: { $in: d.allocations.map((a: Doc) => a.invoice) } }); const ps = [...new Set(inv.map((i) => i.project))]; project = ps.length === 1 ? ps[0] : null; }
        if (d.receiptType === 'Retention release') { const held = await balance(ctx, '1210', { party: d.client, project: d.project }); assert(total <= held + 0.005, `Retention receivable on this project is ${fmt(held)}.`); }
        await post(ctx, { date: d.date, entity: 'receipts', docId: d._id, no: d.no, narration: `${d.receiptType} ${d.reference}`, project, client: d.client, lines: [{ account: bank(d.mode), debit: d.amount }, { account: '1220', debit: d.tds || 0, ...p }, { account: d.receiptType === 'Advance' ? '2170' : d.receiptType === 'Retention release' ? '1210' : '1200', credit: total, ...p }] });
      },
      reverse: async (ctx, d, _i, remarks) => {
        assert(!d.reconciled, 'This receipt is bank reconciled. Undo the reconciliation first.');
        if (d.receiptType === 'Advance') { const adv = -(await balance(ctx, '2170', { party: d.client, project: d.project })); assert(adv + 0.005 >= d.amount + (d.tds || 0), 'Part of this advance is already adjusted in a bill.'); }
        if (d.receiptType === 'Against invoice') await applyReceipt(ctx, d, -1);
        await reverse(ctx, 'receipts', d._id, remarks);
      },
    },
  },
  expenses: {
    beforeSave: (_ctx, d) => past(d.date, 'Expense date'),
    actions: {
      approve: async (ctx, d) => {
        const own = d.paidBy.startsWith('Employee');
        await post(ctx, { date: d.date, entity: 'expenses', docId: d._id, no: d.no, narration: `${d.category}: ${d.description}`.slice(0, 200), project: d.project, workOrder: d.workOrder, lines: [{ account: '5500', debit: d.amount }, { account: '1230', debit: d.gstAmount || 0 }, own ? { account: '2180', credit: d.total, party: d.claimedBy, partyType: 'user' } : { account: d.paidBy === 'Company cash' ? '1110' : '1100', credit: d.total }] });
        if (!own) return { status: 'Paid' };
      },
    },
  },
  vendorBills: {
    beforeSave: async (ctx, d) => {
      past(d.date, 'Bill date'); if (d.dueDate && d.date) assert(d.dueDate >= d.date, 'Due date cannot be before the bill date.');
      assert(!(await c(ctx, 'vendorBills').findOne({ vendor: d.vendor, billNo: d.billNo, active: true, _id: { $ne: d._id } }, S(ctx))), `Bill ${d.billNo} from this vendor is already recorded.`);
      const po = await matchBill(ctx, d); if (po) d.project = po.project; else for (const l of d.lines ?? []) assert(l.item || l.description, 'Describe every bill line.');
    },
    actions: {
      submit: async (ctx, d) => { await matchBill(ctx, d); assert(d.net > 0, 'Net payable must be more than zero.'); },
      approve: async (ctx, d) => {
        const po = await matchBill(ctx, d), p = { party: d.vendor, partyType: 'vendor' as const };
        if (d.advanceAdjusted > 0) { const a = await vendorAdvance(ctx, d.vendor); assert(d.advanceAdjusted <= a + 0.005, `Vendor advance available is ${fmt(Math.max(0, a))}.`); }
        let accrued = 0;
        if (po) { for (const l of d.lines) { const x = po.lines.find((y: Doc) => y.item === l.item); x.billedQty = r3((x.billedQty || 0) + l.qty); accrued += r2(l.qty * x.rate); } await patch(ctx, 'purchaseOrders', po._id, { lines: po.lines }); }
        const saved = po ? r2(accrued - d.subTotal) : 0; // billed below the ordered rate
        await post(ctx, { date: d.date, entity: 'vendorBills', docId: d._id, no: d.no, narration: `Vendor bill ${d.billNo}`, project: d.project, lines: [...(po ? [{ account: '2160', debit: r2(accrued), ...p }, { account: '5900', credit: saved }] : [{ account: '5500', debit: d.subTotal }]), { account: '5100', debit: d.freight || 0 }, { account: '1230', debit: d.gstAmount }, { account: '2100', credit: d.net, ...p }, { account: '2130', credit: d.tdsAmount, ...p }, { account: '1400', credit: d.advanceAdjusted || 0, ...p }] });
      },
    },
  },
  payments: {
    beforeSave: async (ctx, d) => { past(d.date, 'Payment date'); await checkPayment(ctx, d); },
    actions: {
      submit: (ctx, d) => checkPayment(ctx, d),
      post: async (ctx, d) => {
        await checkPayment(ctx, d); await applyPayment(ctx, d, 1);
        const account = PAY[d.payType]?.account ?? { 'Vendor advance': '1400', 'Retention release': '2110', 'Statutory dues': '2150' }[d.payType as string]!;
        const party = d.vendor ? { party: d.vendor, partyType: 'vendor' as const } : d.employee ? { party: d.employee, partyType: 'user' as const } : {};
        await post(ctx, { date: d.date, entity: 'payments', docId: d._id, no: d.no, narration: `${d.payType} ${d.reference}`, lines: [{ account, debit: d.amount, ...party }, { account: bank(d.mode), credit: d.amount }] });
      },
      reverse: async (ctx, d, _i, remarks) => {
        assert(!d.reconciled, 'This payment is bank reconciled. Undo the reconciliation first.');
        if (d.payType === 'Vendor advance' && !d.subcontract) assert((await vendorAdvance(ctx, d.vendor)) + 0.005 >= d.amount, 'Part of this advance was already adjusted in a bill.');
        await applyPayment(ctx, d, -1); await reverse(ctx, 'payments', d._id, remarks);
      },
    },
  },
};
function checkReceipt(d: Rec) {
  past(d.date, 'Receipt date');
  if (d.receiptType === 'Against invoice') {
    const a = r2(sum(d.allocations, (x: Doc) => x.amount)), t = r2((d.amount || 0) + (d.tds || 0));
    assert(d.allocations?.length, 'Allocate the receipt to at least one invoice.');
    assert(new Set(d.allocations.map((x: Doc) => x.invoice)).size === d.allocations.length, 'The same invoice is allocated twice.');
    assert(Math.abs(a - t) < 0.005, `Allocations (${fmt(a)}) must equal amount + TDS (${fmt(t)}).`);
  } else { d.allocations = []; assert(d.project, `${d.receiptType} needs a project.`); }
}
async function applyReceipt(ctx: Ctx, d: Rec, sign: 1 | -1) {
  for (const a of d.allocations) {
    const i = await load(ctx, 'invoices', a.invoice); assert(i.client === d.client, `${i.no} belongs to a different client.`);
    if (sign > 0) { assert(['Posted', 'Partially Paid'].includes(i.status), `${i.no} is ${i.status}.`); assert(a.amount <= i.balance + 0.005, `${i.no}: only ${fmt(i.balance)} is due.`); }
    const paid = r2((i.paid || 0) + sign * a.amount);
    await patch(ctx, 'invoices', i._id, { paid }, { status: paidStatus(paid, i.receivable, 'Posted'), action: sign > 0 ? 'Receipt' : 'Receipt reversed', note: `${d.no}: ${fmt(a.amount)}` });
  }
}
