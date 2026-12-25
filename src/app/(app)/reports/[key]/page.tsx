'use client';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Download, Printer } from 'lucide-react';
import { ACCOUNTS } from '@/config/accounts';
import { FieldInput } from '@/components/fields';
import { useApp } from '@/components/app-context';
import { Badge, Button, Empty, ErrorNote, PageHead, Skeleton, Td, cx } from '@/components/ui';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtMoney, fmtNum } from '@/lib/format';

const REF: Record<string, string> = { project: 'projects', client: 'clients', store: 'stores' }, right = (t?: string) => ['money', 'number', 'percent'].includes(t ?? '');
const show = (c: Doc, v: any) => (v === null || v === undefined || v === '' ? '–' : c.type === 'money' ? fmtMoney(v) : c.type === 'number' ? fmtNum(v) : c.type === 'percent' ? `${fmtNum(v)}%` : c.type === 'date' ? (String(v).length > 10 ? fmtDateTime(v) : fmtDate(v)) : c.type === 'status' ? <Badge>{v}</Badge> : String(v));
export default function Report() {
  const { key } = useParams<{ key: string }>(), app = useApp(), sp = useSearchParams(), router = useRouter(), q = Object.fromEntries(sp), { data: d, error, loading, reload } = useApi(`reports/${key}${qs(q)}`), [sort, setSort] = useState<{ k: string; d: 1 | -1 } | null>(null), set = (x: Doc) => router.replace(`/reports/${key}${qs({ ...q, ...x })}`, { scroll: false });
  const rows: Doc[] = d ? (sort ? [...d.rows].sort((a, b) => sort.d * (typeof a[sort.k] === 'number' ? (a[sort.k] ?? 0) - (b[sort.k] ?? 0) : String(a[sort.k] ?? '').localeCompare(String(b[sort.k] ?? ''), undefined, { numeric: true }))) : d.rows) : [];
  return (
    <>
      <PageHead back={{ href: '/reports', label: 'Reports' }} title={d?.label ?? 'Report'} sub={d?.desc}><Button className="no-print" onClick={() => print()}><Printer size={16} />Print</Button><a className="btn btn-primary no-print" href={`/api/reports/${key}${qs({ ...q, format: 'csv' })}`}><Download size={16} />Export CSV</a></PageHead>
      {error && <ErrorNote error={error} retry={reload} />}
      {d && <section className="card">
        {d.filters.length > 0 && <div className="no-print flex flex-wrap items-end gap-3 p-3">{d.filters.flatMap((f: string) => (f === 'period' ? ['from', 'to'] : [f])).map((f: string) => <div key={f} className={REF[f] ? 'w-60' : ''}><span className="mb-1 block text-[13px] font-semibold capitalize">{f}</span>{REF[f] ? <FieldInput f={{ key: f, label: f, type: 'ref', ref: REF[f] }} doc={{}} value={q[f] ?? null} onChange={(v) => set({ [f]: v })} /> : f === 'account' ? <select className="input" aria-label="Account" value={q.account ?? ''} onChange={(e) => set({ account: e.target.value })}><option value="">All</option>{Object.entries(ACCOUNTS).map(([k, a]) => <option key={k} value={k}>{a.name}</option>)}</select> : <input type={f === 'month' ? 'month' : 'date'} className="input" aria-label={f} value={q[f] ?? ''} onChange={(e) => set({ [f]: e.target.value })} />}</div>)}{Object.keys(q).length > 0 && <Button kind="ghost" onClick={() => router.replace(`/reports/${key}`)}>Clear</Button>}</div>}
        {!rows.length ? <Empty title="No data for these filters" /> : <div className={cx('scroll-x border-t', loading && 'opacity-60')}><table className="w-full"><thead><tr className="border-b">{d.columns.map((c: Doc) => <th key={c.key} className={cx('th px-4 py-2', right(c.type) && '!text-right')}><button type="button" className={cx('inline-flex items-center gap-1', right(c.type) && 'flex-row-reverse')} onClick={() => setSort({ k: c.key, d: sort?.k === c.key && sort!.d === 1 ? -1 : 1 })}>{c.label}{sort?.k === c.key && (sort!.d === 1 ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}</button></th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className="border-b last:border-0">{d.columns.map((c: Doc) => <Td key={c.key} r={right(c.type)} className={cx(c.type === 'money' && r[c.key] < 0 && 'text-bad', !right(c.type) && 'max-w-md')}>{show(c, r[c.key])}</Td>)}</tr>)}</tbody>{d.totals && Object.keys(d.totals).length > 0 && <tfoot><tr className="border-t bg-sunken font-bold">{d.columns.map((c: Doc, i: number) => <Td key={c.key} r={right(c.type)}>{i === 0 ? 'Total' : c.key in d.totals ? fmtMoney(d.totals[c.key]) : ''}</Td>)}</tr></tfoot>}</table></div>}
        <p className="border-t px-4 py-2.5 text-[13px] text-ink-2">{rows.length} {rows.length === 1 ? 'row' : 'rows'} · {app.company.name} · {fmtDateTime(new Date().toISOString())}{d.note && ` · ${d.note}`}</p>
      </section>}
      {!d && !error && <Skeleton />}
    </>
  );
}
