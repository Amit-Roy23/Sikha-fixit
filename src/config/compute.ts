import type { Doc } from './types';
import { daysBetween, r2, r3, sum } from '@/lib/format';

const amt = (rows: Doc[] = []) => rows.map((l) => ({ ...l, amount: r2((Number(l.qty) || 0) * (Number(l.rate) || 0)) }));
const gstOf = (rows: Doc[] = [], factor = 1) => r2(rows.reduce((a, l) => a + r2((l.amount || 0) * factor * ((Number(l.gst) || 0) / 100)), 0));

/** Cost and quoted rate for one unit of a rate-library or BOQ line. */
export function unitRate(l: Doc) {
  const n = (k: string) => Number(l[k]) || 0;
  const cost = r2(n('material') * (1 + n('wastage') / 100) + n('labour') + n('equipment') + n('subcontract'));
  return { cost, rate: r2(cost * (1 + n('overhead') / 100) * (1 + n('margin') / 100)) };
}

/**
 * Derived values, shared by the form (live preview) and the server (source of truth).
 * Pure: returns a new object.
 */
const C: Record<string, (d: Doc) => Doc> = {
  rateItems: (d) => ({ ...d, ...unitRate(d) }),
  boqs: (d) => {
    const lines = (d.lines ?? []).map((l: Doc) => { const u = unitRate(l); return { ...l, ...u, amount: r2(u.rate * (Number(l.qty) || 0)) }; });
    const costTotal = r2(sum(lines, (l: Doc) => r2(l.cost * (Number(l.qty) || 0)))), subTotal = r2(sum(lines, (l: Doc) => l.amount));
    const f = 1 - (Number(d.discount) || 0) / 100, taxable = r2(subTotal * f), gstAmount = gstOf(lines, f);
    return { ...d, lines, costTotal, subTotal, discountAmount: r2(subTotal - taxable), taxable, gstAmount, total: r2(taxable + gstAmount), marginPct: taxable ? r2(((taxable - costTotal) / taxable) * 100) : 0 };
  },
  quotations: (d) => {
    const lines = amt(d.lines), subTotal = r2(sum(lines, (l) => l.amount)), f = 1 - (Number(d.discount) || 0) / 100, taxable = r2(subTotal * f), gstAmount = gstOf(lines, f);
    return { ...d, lines, subTotal, discountAmount: r2(subTotal - taxable), taxable, gstAmount, total: r2(taxable + gstAmount) };
  },
  contracts: (d) => ({ ...d, boq: amt(d.boq) }),
  projects: (d) => (d.costCodes?.length ? { ...d, budget: r2(sum(d.costCodes, (x: Doc) => x.budget)) } : d),
  tasks: (d) => ({ ...d, duration: d.plannedStart && d.plannedFinish ? daysBetween(d.plannedStart, d.plannedFinish) + 1 : 0 }),
  dprs: (d) => ({ ...d, manpowerTotal: sum(d.manpower, (m: Doc) => m.count) }),
  measurements: (d) => {
    const dims = (d.dims ?? []).map((l: Doc) => {
      const parts = ['length', 'breadth', 'height'].map((k) => l[k]).filter((v) => v !== null && v !== undefined && v !== '');
      return { ...l, qty: r3(parts.reduce((a, v) => a * Number(v), Number(l.nos) || 0) * (l.deduct ? -1 : 1)) };
    });
    return { ...d, dims, qty: sum(dims, (l: Doc) => l.qty) };
  },
  variations: (d) => { const lines = amt(d.lines); return { ...d, lines, amount: r2(sum(lines, (l) => l.amount)) }; },
  workPackages: (d) => { const lines = amt(d.lines); return { ...d, lines, estimatedValue: r2(sum(lines, (l) => l.amount)) }; },
  subcontracts: (d) => { const lines = amt(d.lines); return { ...d, lines, total: r2(sum(lines, (l) => l.amount)) }; },
  subBills: (d) => {
    const n = (k: string) => Number(d[k]) || 0;
    const net = r2(n('gross') - n('retentionAmount') - n('advanceRecoveryAmount') - n('otherRecovery') + n('gstAmount') - n('tdsAmount'));
    return { ...d, net, paid: n('paid'), balance: r2(net - n('paid')) };
  },
  raBills: (d) => { const n = (k: string) => Number(d[k]) || 0; return { ...d, net: r2(n('gross') - n('retentionAmount') - n('advanceRecoveryAmount') + n('gstAmount')) }; },
  invoices: (d) => {
    const lines = amt(d.lines), subTotal = r2(sum(lines, (l) => l.amount)), gstAmount = gstOf(lines), total = r2(subTotal + gstAmount);
    const receivable = r2(total - (Number(d.retentionAmount) || 0) - (Number(d.advanceAdjusted) || 0));
    return { ...d, lines, subTotal, gstAmount, total, receivable, paid: Number(d.paid) || 0, balance: r2(receivable - (Number(d.paid) || 0)) };
  },
  purchaseOrders: (d) => { const lines = amt(d.lines), subTotal = r2(sum(lines, (l) => l.amount)), gstAmount = gstOf(lines); return { ...d, lines, subTotal, gstAmount, total: r2(subTotal + gstAmount + (Number(d.freight) || 0)) }; },
  grns: (d) => ({ ...d, lines: (d.lines ?? []).map((l: Doc) => ({ ...l, accepted: r3((Number(l.received) || 0) - (Number(l.rejected) || 0)) })) }),
  vendorBills: (d) => {
    const lines = amt(d.lines), subTotal = r2(sum(lines, (l) => l.amount)), gstAmount = gstOf(lines), total = r2(subTotal + gstAmount + (Number(d.freight) || 0));
    const tdsAmount = r2((subTotal * (Number(d.tds) || 0)) / 100), net = r2(total - tdsAmount - (Number(d.advanceAdjusted) || 0));
    return { ...d, lines, subTotal, gstAmount, total, tdsAmount, net, paid: Number(d.paid) || 0, balance: r2(net - (Number(d.paid) || 0)) };
  },
  expenses: (d) => ({ ...d, total: r2((Number(d.amount) || 0) + (Number(d.gstAmount) || 0)) }),
  payments: (d) => (d.allocations?.length ? { ...d, amount: r2(sum(d.allocations, (a: Doc) => a.amount)) } : d),
  employees: (d) => ({ ...d, grossSalary: r2((Number(d.basic) || 0) + (Number(d.hra) || 0) + (Number(d.allowance) || 0)) }),
  leaves: (d) => ({ ...d, days: d.from && d.to ? (d.halfDay ? 0.5 : daysBetween(d.from, d.to) + 1) : 0 }),
  stockCounts: (d) => ({ ...d, lines: (d.lines ?? []).map((l: Doc) => ({ ...l, variance: r3((Number(l.counted) || 0) - (Number(l.system) || 0)) })) }),
  payrolls: (d) => {
    const lines = (d.lines ?? []).map((l: Doc) => ({ ...l, net: r2((l.gross || 0) - (l.pf || 0) - (l.esi || 0) - (l.pt || 0) - (Number(l.advance) || 0)) }));
    const netTotal = r2(sum(lines, (l: Doc) => l.net)), grossTotal = r2(sum(lines, (l: Doc) => l.gross));
    return { ...d, lines, employeesCount: lines.length, grossTotal, netTotal, deductionTotal: r2(grossTotal - netTotal), employerTotal: r2(sum(lines, (l: Doc) => (l.employerPf || 0) + (l.employerEsi || 0))), paid: Number(d.paid) || 0, balance: r2(netTotal - (Number(d.paid) || 0)) };
  },
};
C.vendorQuotes = C.purchaseOrders;

export const compute = (entity: string, d: Doc): Doc => (C[entity] ? C[entity](d) : d);
