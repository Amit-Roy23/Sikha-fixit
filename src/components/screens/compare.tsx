'use client';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtMoney, fmtNum } from '@/lib/format';
import { useApp } from '../app-context';
import { Badge, Button, Card, Empty, ErrorNote, Skeleton, Td, Th, cx } from '../ui';

export function Comparison({ rfq, onAward }: { rfq: string; onAward?: (vendor: string) => void }) {
  const { can } = useApp(), { data: d, error, reload } = useApi(`data/comparison?rfq=${rfq}`);
  if (error) return <ErrorNote error={error} retry={reload} />; if (!d) return <div className="card"><Skeleton /></div>;
  const pending = d.vendors.filter((v: Doc) => !v.quoted), add = can('vendorQuotes', 'create') && d.status === 'Sent';
  return (
    <Card title="Comparative statement" action={add && <Link className="btn btn-sm" href={`/e/vendorQuotes/new?rfq=${rfq}`}>Record vendor quote</Link>} pad={false}>
      {pending.length > 0 && <p className="px-4 pb-3 text-ink-2">Waiting for: {pending.map((v: Doc) => v.name).join(', ')}</p>}
      {!d.quotes.length ? <Empty title="No quotes received">{d.status === 'Draft' ? 'Send the RFQ to the vendors first.' : 'Record each vendor’s rates to compare them here.'}</Empty> : (
        <div className="scroll-x border-t"><table className="w-full"><thead><tr className="border-b"><Th>Item</Th><Th r>Qty</Th>{d.quotes.map((q: Doc) => <th key={q._id} className="th min-w-40 px-4 py-2 !text-right"><Link className="hover:underline" href={`/e/vendorQuotes/${q._id}`}>{q.name}</Link></th>)}</tr></thead>
          <tbody>
            {d.lines.map((l: Doc, i: number) => <tr key={i} className="border-b"><Td className="font-medium">{l.item}</Td><Td r>{fmtNum(l.qty)} {l.unit}</Td>{l.rates.map((r: Doc) => <Td key={r.vendor} r className={cx(r.rate !== null && r.rate === l.low && 'font-bold text-good')}>{r.rate === null ? 'Not quoted' : fmtMoney(r.rate)}</Td>)}</tr>)}
            {([['Sub-total', 'subTotal'], ['Freight & other', 'freight'], ['GST', 'gstAmount']] as const).map(([l, k]) => <tr key={k} className="border-b text-ink-2"><Td>{l}</Td><Td />{d.quotes.map((q: Doc) => <Td key={q._id} r>{fmtMoney(q[k] || 0)}</Td>)}</tr>)}
            <tr className="border-b bg-sunken font-bold"><Td>Total</Td><Td />{d.quotes.map((q: Doc) => <Td key={q._id} r>{fmtMoney(q.total)}</Td>)}</tr>
            <tr className="border-b"><Td className="text-ink-2">Rank</Td><Td />{d.quotes.map((q: Doc) => <Td key={q._id} r><Badge tone={q.rank === 1 ? 'good' : 'mute'}>{`L${q.rank}`}</Badge></Td>)}</tr>
            <tr className="border-b"><Td className="text-ink-2">Delivery</Td><Td />{d.quotes.map((q: Doc) => <Td key={q._id} r>{q.deliveryDays} days</Td>)}</tr>
            <tr className="border-b"><Td className="text-ink-2">Payment terms</Td><Td />{d.quotes.map((q: Doc) => <td key={q._id} className="px-4 py-2.5 text-right">{q.paymentTerms || '–'}</td>)}</tr>
            <tr><Td className="text-ink-2">Vendor rating</Td><Td />{d.quotes.map((q: Doc) => { const v = d.vendors.find((x: Doc) => x._id === q.vendor); return <Td key={q._id} r>{v?.rating ? `${v.rating} / 5` : 'Not rated'}</Td>; })}</tr>
            {(onAward || d.awarded) && <tr className="border-t"><Td /><Td />{d.quotes.map((q: Doc) => <td key={q._id} className="px-4 py-3 text-right">{d.awarded === q.vendor ? <span className="inline-flex items-center gap-1.5 font-bold text-good"><Trophy size={16} />Awarded</span> : onAward && <Button size="sm" kind={q.rank === 1 ? 'primary' : undefined} onClick={() => onAward(q.vendor)}>Award</Button>}</td>)}</tr>}
          </tbody></table></div>)}
      {d.reason && <p className="border-t px-4 py-3"><b>Award justification:</b> {d.reason}</p>}
    </Card>
  );
}
export function Scenarios({ boq }: { boq: string }) {
  const { data: d, error, reload } = useApi(`data/scenarios?boq=${boq}`);
  if (error) return <ErrorNote error={error} retry={reload} />; if (!d) return <div className="card"><Skeleton /></div>;
  return (
    <Card title="Compare scenarios" pad={false}>
      {d.rows.length < 2 && <p className="px-4 pb-3 text-ink-2">Only one version exists. Use “Copy as new scenario” in the menu above to build an alternative and compare both here.</p>}
      <div className="scroll-x border-t"><table className="w-full"><thead><tr className="border-b"><Th>Item</Th>{d.rows.map((r: Doc) => <th key={r._id} className="th min-w-44 px-4 py-2 !text-right"><Link className="link" href={`/e/boqs/${r._id}`}>{r.scenario || 'Base'}</Link><span className="block font-normal">{r.no} · {r.status}</span></th>)}</tr></thead>
        <tbody>
          {([['Estimated cost', 'costTotal'], ['Quoted value', 'subTotal'], ['After discount', 'taxable'], ['GST', 'gstAmount'], ['Grand total', 'total']] as const).map(([l, k]) => <tr key={k} className={cx('border-b', k === 'total' && 'bg-sunken font-bold')}><Td>{l}</Td>{d.rows.map((r: Doc) => <Td key={r._id} r>{fmtMoney(r[k])}</Td>)}</tr>)}
          <tr className="border-b-2"><Td>Margin after discount</Td>{d.rows.map((r: Doc) => <Td key={r._id} r className={r.marginPct < 0 ? 'text-bad' : ''}>{fmtNum(r.marginPct)}%</Td>)}</tr>
          {d.lines.map((l: Doc) => <tr key={l.description} className="border-b last:border-0"><Td className="max-w-md">{l.description}</Td>{l.values.map((v: Doc | null, i: number) => <Td key={i} r>{v ? <>{fmtMoney(v.amount)}<span className="block text-[12.5px] text-ink-2">{fmtNum(v.qty)} × {fmtMoney(v.rate)}</span></> : 'Not included'}</Td>)}</tr>)}
        </tbody></table></div>
    </Card>
  );
}
