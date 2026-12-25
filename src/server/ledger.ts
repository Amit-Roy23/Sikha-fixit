import { ACCOUNTS } from '@/config/accounts';
import { r2, r3, sum, today } from '@/lib/format';
import { newId } from './db';
import { c, S, type Ctx, type Rec } from './ctx';
import { assert } from './errors';
import { find, load } from './engine';

export interface JLine { account: string; debit?: number; credit?: number; party?: string | null; partyType?: 'client' | 'vendor' | 'user' }
export interface JEntry { date: string; entity: string; docId: string; no: string; narration: string; project?: string | null; workOrder?: string | null; amc?: string | null; client?: string | null; lines: JLine[] }

/** Posts one balanced, append-only journal entry. */
export async function post(ctx: Ctx, j: JEntry) {
  const lines = j.lines.map((l) => ({ account: l.account, debit: r2(l.debit ?? 0), credit: r2(l.credit ?? 0), party: l.party ?? null, partyType: l.partyType ?? null }))
    .map((l) => (l.debit < 0 ? { ...l, credit: r2(l.credit - l.debit), debit: 0 } : l.credit < 0 ? { ...l, debit: r2(l.debit - l.credit), credit: 0 } : l))
    .filter((l) => l.debit || l.credit);
  if (!lines.length) return;
  for (const l of lines) assert(ACCOUNTS[l.account as any], `Unknown account ${l.account}`);
  const dr = r2(sum(lines, (l) => l.debit)), cr = r2(sum(lines, (l) => l.credit));
  assert(Math.abs(dr - cr) < 0.005, `Ledger entry for ${j.no} does not balance (Dr ${dr} / Cr ${cr}).`, 500);
  await c(ctx, 'journal').insertOne({ _id: newId(), ...j, project: j.project ?? null, workOrder: j.workOrder ?? null, amc: j.amc ?? null, client: j.client ?? null, lines, total: dr, at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, reversed: false }, S(ctx));
}
/** Reverses every live entry of a document with a mirrored entry; nothing is deleted. */
export async function reverse(ctx: Ctx, entity: string, docId: string, reason: string) {
  for (const j of await find(ctx, 'journal', { entity, docId, reversed: false, reversalOf: { $exists: false } })) {
    const id = newId();
    await c(ctx, 'journal').insertOne({ ...j, _id: id, date: today(), narration: `Reversal: ${j.narration} (${reason})`, reversalOf: j._id, reversed: false, at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, lines: j.lines.map((l: JLine) => ({ ...l, debit: l.credit, credit: l.debit })) }, S(ctx));
    await c(ctx, 'journal').updateOne({ _id: j._id }, { $set: { reversed: true, reversedBy: id } }, S(ctx));
  }
}
/** Net balance (debit − credit) of an account for a party / project. */
export async function balance(ctx: Ctx, account: string, match: { party?: string; project?: string | null }) {
  const r = await c(ctx, 'journal').aggregate([
    ...(match.project ? [{ $match: { project: match.project } }] : []), { $unwind: '$lines' },
    { $match: { 'lines.account': account, ...(match.party ? { 'lines.party': match.party } : {}) } },
    { $group: { _id: null, b: { $sum: { $subtract: ['$lines.debit', '$lines.credit'] } } } },
  ], S(ctx)).toArray();
  return r2(r[0]?.b ?? 0);
}

export interface Move { store: string; item: string; qty: number; rate?: number; value?: number; kind: string; entity: string; docId: string; no: string; date: string; project?: string | null; workOrder?: string | null; ticket?: string | null; request?: string | null; instruction?: string | null }
/** Moves stock at weighted-average cost. Negative stock is impossible. Returns the value moved (positive). */
export async function move(ctx: Ctx, m: Move): Promise<number> {
  const id = `${m.store}:${m.item}`, bal = await c(ctx, 'stockBalances').findOne({ _id: id }, S(ctx)), have = bal?.qty ?? 0, val = bal?.value ?? 0;
  const avg = have > 0 ? val / have : 0;
  let value: number;
  if (m.qty < 0) {
    if (have + m.qty < -0.0005) {
      const [i, s] = [await load(ctx, 'items', m.item), await load(ctx, 'stores', m.store)];
      assert(false, `Not enough stock: ${i.name} in ${s.name} has ${r3(have)} ${i.unit}, needed ${r3(-m.qty)}.`);
    }
    // Emptying a store clears its full value; otherwise never take out more value than is left.
    value = Math.abs(have + m.qty) < 0.0005 ? val : Math.min(m.value ?? r2(avg * -m.qty), val);
  } else {
    let rate = m.rate;
    if (rate === undefined && m.value === undefined) rate = avg || (await load(ctx, 'items', m.item)).stdRate || 0;
    value = m.value ?? r2(rate! * m.qty);
  }
  const s = Math.sign(m.qty), qtyAfter = r3(have + m.qty), valueAfter = qtyAfter === 0 ? 0 : r2(val + s * value);
  await c(ctx, 'stockBalances').updateOne({ _id: id }, { $set: { store: m.store, item: m.item, qty: qtyAfter, value: valueAfter, updatedAt: new Date().toISOString() } }, { upsert: true, ...S(ctx) });
  await c(ctx, 'stockLedger').insertOne({ _id: newId(), ...m, qty: r3(m.qty), value: r2(s * value), rate: m.qty ? r2(value / Math.abs(m.qty)) : 0, balance: qtyAfter, balanceValue: valueAfter, at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name }, S(ctx));
  return value;
}
export const lineById = (doc: Rec, path: string, id: string) => (doc[path] ?? []).find((l: any) => l.id === id);
