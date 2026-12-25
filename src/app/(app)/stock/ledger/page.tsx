'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { FieldInput } from '@/components/fields';
import { useApp } from '@/components/app-context';
import { Empty, ErrorNote, PageHead, Pager, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum } from '@/lib/format';

export default function StockLedger() {
  const sp = useSearchParams(), router = useRouter(), app = useApp(), q = Object.fromEntries(sp), { data: d, error, reload } = useApi(`data/stockLedger${qs(q)}`), set = (x: Doc) => router.replace(`/stock/ledger${qs({ ...q, page: undefined, ...x })}`, { scroll: false }), store = Object.fromEntries((d?.stores ?? []).map((s: Doc) => [s._id, s.name]));
  const job = (r: Doc) => { const [k, m] = r.project ? ['projects', d.projects] : r.workOrder ? ['workOrders', d.workOrders] : r.request ? ['materialRequests', d.requests] : ['', {}], id = r.project ?? r.workOrder ?? r.request; return id && m[id] ? (app.can(k, 'view') ? <Link className="link" href={`/e/${k}/${id}`}>{m[id].name}</Link> : m[id].name) : r.instruction ?? '–'; };
  return (
    <>
      <PageHead title="Stock ledger" sub="Every movement with its source document and job." />
      <section className="card">
        <div className="flex flex-wrap items-center gap-2 p-3"><div className="w-60"><FieldInput f={{ key: 'item', label: 'Item', type: 'ref', ref: 'items' }} doc={{}} value={q.item ?? null} onChange={(v) => set({ item: v })} /></div><select className="input !w-auto" aria-label="Store" value={q.store ?? ''} onChange={(e) => set({ store: e.target.value })}><option value="">All stores</option>{(d?.stores ?? []).map((s: Doc) => <option key={s._id} value={s._id}>{s.name}</option>)}</select><input type="date" className="input !w-auto" aria-label="From" value={q.from ?? ''} onChange={(e) => set({ from: e.target.value })} /><input type="date" className="input !w-auto" aria-label="To" value={q.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></div>
        {error ? <div className="p-3"><ErrorNote error={error} retry={reload} /></div> : !d ? <Skeleton /> : !d.rows.length ? <Empty title="No movements found" /> : <div className="border-t"><Table head={<><Th>Date</Th><Th>Item</Th><Th>Store</Th><Th>Document</Th><Th>Job</Th><Th r>In</Th><Th r>Out</Th><Th r>Balance</Th><Th r>Rate</Th><Th r>Value</Th></>}>{d.rows.map((r: Doc) => <tr key={r._id} className="border-b last:border-0"><Td className="num">{fmtDate(r.date)}</Td><Td>{d.items[r.item]?.name}</Td><Td>{store[r.store]}</Td><Td><Link className="link ref" href={`/e/${r.entity}/${r.docId}`}>{r.no}</Link><span className="block text-[13px] text-ink-2">{r.kind}</span></Td><Td className="max-w-60">{job(r)}</Td><Td r>{r.qty > 0 ? fmtNum(r.qty) : ''}</Td><Td r>{r.qty < 0 ? fmtNum(-r.qty) : ''}</Td><Td r className="font-semibold">{fmtNum(r.balance)}</Td><Td r>{fmtMoney(r.rate)}</Td><Td r>{fmtMoney(r.value)}</Td></tr>)}</Table><Pager page={d.page} limit={50} total={d.total} onPage={(p) => set({ page: p })} /></div>}
      </section>
    </>
  );
}
