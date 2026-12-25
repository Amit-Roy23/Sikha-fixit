import type { Doc } from '@/config/types';
import { r2, r3, sum, today } from '@/lib/format';
import { c, S, type Ctx, type Rec } from '../ctx';
import { assert, bad } from '../errors';
import { find, insert, load, patch, type Hooks } from '../engine';
import { post } from '../ledger';
import { range } from './commercial';

const scLine = (sc: Rec, id: string) => sc.lines.find((l: Doc) => l.id === id) ?? bad('Order item not found');
const release = (ctx: Ctx, d: Rec) => c(ctx, 'subMeasurements').updateMany({ subBill: d._id }, { $set: { subBill: null } }, S(ctx));

export const subcontractHooks: Record<string, Hooks> = {
  workPackages: {
    beforeSave: (_ctx, d) => range(d.startDate, d.endDate, 'Finish date'),
    actions: {
      award: async (ctx, d, i) => {
        const s = await insert(ctx, 'subcontracts', { title: d.title, project: d.project, vendor: i.vendor, package: d._id, scope: d.scope, startDate: d.startDate, endDate: d.endDate, lines: d.lines.map((l: Doc) => ({ boqLine: l.boqLine, description: l.description, unit: l.unit, qty: l.qty, rate: l.rate })) }, { note: `From ${d.no}` });
        d.subcontract = s._id;
        return { redirect: `/e/subcontracts/${s._id}/edit`, message: `Subcontract ${s.no} drafted. Add safety and insurance requirements, then submit it.` };
      },
    },
  },
  subcontracts: {
    beforeSave: (_ctx, d) => range(d.startDate, d.endDate, 'Finish date'),
    actions: {
      complete: async (ctx, d, i) => {
        assert(!(await c(ctx, 'subMeasurements').countDocuments({ subcontract: d._id, status: { $in: ['Draft', 'Submitted', 'Returned', 'Verified'] } }, S(ctx))), 'There are unbilled or pending measurements on this order.');
        const v = await load(ctx, 'vendors', d.vendor), n = v.ratingCount || 0;
        await patch(ctx, 'vendors', v._id, { rating: r2(((v.rating || 0) * n + i.rating) / (n + 1)), ratingCount: n + 1 }, { note: `Rated ${i.rating}/5 on ${d.no}` });
      },
    },
  },
  subMeasurements: {
    beforeSave: async (ctx, d) => { const s = await load(ctx, 'subcontracts', d.subcontract); d.project = s.project; assert(!d.date || d.date <= today(), 'Measurement date cannot be in the future.'); },
    actions: {
      approve: async (ctx, d) => {
        const s = await load(ctx, 'subcontracts', d.subcontract), l = scLine(s, d.line), next = r3((l.measuredQty || 0) + d.qty);
        assert(next <= l.qty + 0.0005, `Measured quantity would be ${next} ${l.unit}, above the ordered ${l.qty}.`);
        l.measuredQty = next; await patch(ctx, 'subcontracts', s._id, { lines: s.lines });
      },
    },
  },
  subBills: {
    beforeSave: async (ctx, d, prev) => {
      const s = await load(ctx, 'subcontracts', d.subcontract);
      if (prev) assert(prev.subcontract === d.subcontract, 'The subcontract order cannot be changed on an existing bill.');
      d.vendor = s.vendor; d.project = s.project;
      assert(!(await c(ctx, 'subBills').findOne({ vendor: d.vendor, billNo: d.billNo, active: true, _id: { $ne: d._id } }, S(ctx))), `Bill ${d.billNo} from this subcontractor is already recorded.`);
      const ms = await find(ctx, 'subMeasurements', { subcontract: s._id, status: 'Verified', subBill: { $in: [null, d._id] } });
      assert(ms.length, 'There are no verified, unbilled measurements for this order.');
      const by: Record<string, number> = {}; for (const m of ms) by[m.line] = r3((by[m.line] ?? 0) + m.qty);
      d.lines = Object.entries(by).map(([id, qty]) => { const l = scLine(s, id); return { id, description: l.description, unit: l.unit, qty, rate: l.rate, amount: r2(qty * l.rate) }; });
      d.gross = r2(sum(d.lines, (l: Doc) => l.amount));
      d.retentionAmount = r2((d.gross * (s.retention || 0)) / 100);
      d.advanceRecoveryAmount = Math.min(r2((d.gross * (s.advanceRecovery || 0)) / 100), r2(Math.max(0, (s.advancePaid || 0) - (s.advanceRecovered || 0))));
      d.gstAmount = r2((d.gross * (s.gst || 0)) / 100); d.tdsAmount = r2((d.gross * (s.tds || 0)) / 100);
      if (d.otherRecovery > 0) assert(d.otherRecoveryReason, 'Give the reason for other recoveries.');
      d._pull = ms.map((m) => m._id);
    },
    afterCreate: async (ctx, d) => { await c(ctx, 'subMeasurements').updateMany({ _id: { $in: d._pull } }, { $set: { subBill: d._id } }, S(ctx)); await c(ctx, 'subBills').updateOne({ _id: d._id }, { $unset: { _pull: '' } }, S(ctx)); },
    afterUpdate: async (ctx, d) => { await c(ctx, 'subMeasurements').updateMany({ _id: { $in: d._pull } }, { $set: { subBill: d._id } }, S(ctx)); },
    actions: {
      submit: async (_ctx, d) => { assert(d.net > 0, 'Net payable must be more than zero.'); },
      approve: async (ctx, d) => {
        const s = await load(ctx, 'subcontracts', d.subcontract);
        for (const l of d.lines) { const o = scLine(s, l.id); o.billedQty = r3((o.billedQty || 0) + l.qty); }
        await patch(ctx, 'subcontracts', s._id, { lines: s.lines, advanceRecovered: r2((s.advanceRecovered || 0) + d.advanceRecoveryAmount) });
        for (const m of await find(ctx, 'subMeasurements', { subBill: d._id })) await patch(ctx, 'subMeasurements', m._id, {}, { status: 'Billed', action: 'Billed', note: d.no });
        const p = { party: d.vendor, partyType: 'vendor' as const };
        await post(ctx, { date: d.date, entity: 'subBills', docId: d._id, no: d.no, narration: `Subcontractor bill ${d.billNo}`, project: d.project, lines: [{ account: '5300', debit: r2(d.gross - (d.otherRecovery || 0)) }, { account: '1230', debit: d.gstAmount }, { account: '2100', credit: d.net, ...p }, { account: '2110', credit: d.retentionAmount, ...p }, { account: '1400', credit: d.advanceRecoveryAmount, ...p }, { account: '2130', credit: d.tdsAmount, ...p }] });
      },
      cancel: async (ctx, d) => { await release(ctx, d); }, reject: async (ctx, d) => { await release(ctx, d); },
    },
  },
};
