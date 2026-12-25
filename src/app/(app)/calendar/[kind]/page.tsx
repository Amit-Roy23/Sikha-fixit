'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Badge, Button, Empty, ErrorNote, PageHead, Skeleton, cx, statusTone } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { addMonths, daysInMonth, fmtDate, fmtMonth, today } from '@/lib/format';

const T: Record<string, { title: string; sub: string }> = { pm: { title: 'PM calendar', sub: 'Preventive visits and scheduled work orders.' }, tender: { title: 'Tender calendar', sub: 'Submission deadlines and follow-ups.' }, inspection: { title: 'Inspection calendar', sub: 'Quality and safety inspections, and permit expiry.' } };
const DOT: Record<string, string> = { good: 'bg-[var(--st-good)]', warn: 'bg-[var(--st-warn)]', bad: 'bg-[var(--st-critical)]', info: 'bg-[var(--s1)]', mute: 'bg-ink-3' };
export default function Calendar() {
  const { kind } = useParams<{ kind: string }>(), sp = useSearchParams(), router = useRouter(), t = today(), m = sp.get('month') ?? t.slice(0, 7), { data: d, error, reload } = useApi(T[kind] ? `data/calendar?kind=${kind}&month=${m}` : null);
  if (!T[kind]) return <Empty title="Calendar not found" />;
  const go = (n: number) => router.replace(`/calendar/${kind}?month=${n ? addMonths(m + '-01', n).slice(0, 7) : t.slice(0, 7)}`, { scroll: false }), first = (new Date(m + '-01T00:00:00Z').getUTCDay() + 6) % 7, n = daysInMonth(m), rows: Doc[] = d?.rows ?? [], cells = Array.from({ length: Math.ceil((first + n) / 7) * 7 }, (_, i) => { const k = i - first + 1; return k > 0 && k <= n ? `${m}-${String(k).padStart(2, '0')}` : null; }), days = [...new Set(rows.map((r) => r.date))].sort();
  return (
    <>
      <PageHead title={T[kind].title} sub={T[kind].sub}><Button className="btn-icon" aria-label="Previous month" onClick={() => go(-1)}><ChevronLeft size={18} /></Button><span className="min-w-36 text-center font-bold">{fmtMonth(m)}</span><Button className="btn-icon" aria-label="Next month" onClick={() => go(1)}><ChevronRight size={18} /></Button><Button onClick={() => go(0)}>Today</Button></PageHead>
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : <>
        <div className="card hidden overflow-hidden md:block"><table className="w-full table-fixed border-collapse"><thead><tr>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => <th key={x} className="th border-b px-2.5 py-2">{x}</th>)}</tr></thead><tbody>{Array.from({ length: cells.length / 7 }, (_, w) => <tr key={w}>{cells.slice(w * 7, w * 7 + 7).map((day, i) => { const list = day ? rows.filter((r) => r.date === day) : []; return <td key={i} className={cx('h-28 border-r border-b p-1.5 align-top last:border-r-0', !day && 'bg-sunken/60')}>{day && <><span className={cx('num mb-1 inline-flex size-7 items-center justify-center rounded-full text-[13px]', day === t && 'bg-brand font-bold text-brand-ink')}>{Number(day.slice(8))}</span><ul className="space-y-0.5">{list.slice(0, 3).map((r) => <li key={r._id}><Link href={`/e/${r.entity}/${r._id}`} title={`${r.title} · ${r.status}`} className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[13px] hover:bg-sunken"><i className={cx('size-2 shrink-0 rounded-full', DOT[statusTone(r.status)])} /><span className="truncate">{r.title}</span></Link></li>)}{list.length > 3 && <li className="px-1 text-[13px] text-ink-2">+{list.length - 3} more below</li>}</ul></>}</td>; })}</tr>)}</tbody></table></div>
        <section className="mt-4"><h2 className="sr-only">List</h2>{!rows.length ? <div className="card"><Empty title={`Nothing scheduled in ${fmtMonth(m)}`} /></div> : <ol className="card">{days.map((day) => <li key={day} className="grid gap-x-6 border-b px-4 py-3 last:border-0 sm:grid-cols-[130px_1fr]"><span className={cx('num pt-1 font-bold', day === t && 'text-brand')}>{fmtDate(day)}</span><ul className="min-w-0">{rows.filter((r) => r.date === day).map((r) => <li key={r._id}><Link href={`/e/${r.entity}/${r._id}`} className="flex min-h-9 items-center justify-between gap-3 hover:underline"><span className="min-w-0 truncate">{r.title} <span className="ref text-ink-2">{r.no}</span></span><Badge>{r.status}</Badge></Link></li>)}</ul></li>)}</ol>}</section>
      </>}
    </>
  );
}
