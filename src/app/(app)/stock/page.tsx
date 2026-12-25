'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/components/app-context';
import { Badge, Empty, ErrorNote, PageHead, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtMoney, fmtNum, sum } from '@/lib/format';

export default function Stock() {
  const app = useApp(), sp = useSearchParams(), router = useRouter(), q = Object.fromEntries(sp), { data: d, error, reload } = useApi(`data/stock${qs({ store: q.store })}`), [text, setText] = useState(''), [zero, setZero] = useState(false);
  const rows: Doc[] = (d?.rows ?? []).filter((r: Doc) => (q.low ? r.low : zero || r.qty !== 0 || r.low) && (!text || `${r.name} ${r.no} ${r.category}`.toLowerCase().includes(text.toLowerCase()))), names = Object.fromEntries((d?.stores ?? []).map((s: Doc) => [s._id, s.name])), set = (x: Doc) => router.replace(`/stock${qs({ ...q, ...x })}`), money = app.me.role !== 'site';
  return (
    <>
      <PageHead title="Stock on hand" sub="Posted receipts, issues, returns, transfers and counts at weighted average cost.">{app.can('stockTxns', 'create') && <Link className="btn btn-primary" href="/e/stockTxns/new"><Plus size={17} />Issue / return / transfer</Link>}</PageHead>
      <section className="card">
        <div className="flex flex-wrap items-center gap-3 p-3"><input type="search" className="input max-w-xs" placeholder="Search items" aria-label="Search items" value={text} onChange={(e) => setText(e.target.value)} /><select className="input !w-auto" aria-label="Store" value={q.store ?? ''} onChange={(e) => set({ store: e.target.value })}><option value="">All stores</option>{(d?.stores ?? []).map((s: Doc) => <option key={s._id} value={s._id}>{s.name}</option>)}</select><label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={!!q.low} onChange={(e) => set({ low: e.target.checked ? 1 : '' })} />Only items to reorder</label><label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={zero} onChange={(e) => setZero(e.target.checked)} />Show zero stock</label></div>
        {error ? <div className="p-3"><ErrorNote error={error} retry={reload} /></div> : !d ? <Skeleton /> : !rows.length ? <Empty title={q.low ? 'Nothing to reorder' : 'No stock to show'}>Post a goods receipt to bring material into a store.</Empty> : <div className="border-t"><Table head={<><Th>Item</Th><Th>Category</Th><Th>By store</Th><Th r>Reorder level</Th><Th r>On hand</Th>{money && <Th r>Value</Th>}<Th /></>}>{rows.map((r) => <tr key={r._id} className="border-b last:border-0"><Td><Link className="link" href={`/e/items/${r._id}`}>{r.name}</Link><span className="ref block text-[13px] text-ink-2">{r.no}</span></Td><Td>{r.category}</Td><Td>{r.stores.filter((s: Doc) => s.qty).map((s: Doc) => <span key={s.store} className="block">{names[s.store]}: <span className="num">{fmtNum(s.qty)}</span></span>)}</Td><Td r>{fmtNum(r.reorderLevel)}</Td><Td r className="font-semibold">{fmtNum(r.qty)} {r.unit}</Td>{money && <Td r>{fmtMoney(r.value)}</Td>}<Td>{r.low && <Badge tone="warn">Reorder</Badge>}<Link className="link block text-[13px]" href={`/stock/ledger?item=${r._id}`}>Ledger</Link></Td></tr>)}{money && <tr className="border-t font-bold"><Td>Total</Td><Td /><Td /><Td /><Td /><Td r>{fmtMoney(sum(rows, (r) => r.value))}</Td><Td /></tr>}</Table></div>}
      </section>
    </>
  );
}
