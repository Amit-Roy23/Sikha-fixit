'use client';
import Link from 'next/link';
import type { Doc } from '@/config/types';
import { fmtDate } from '@/lib/format';
import { Badge, cx } from './ui';

export function TaskRows({ rows, today }: { rows: Doc[]; today: string }) {
  return <ul className="border-t">{rows.map((r) => { const late = r.due && r.due.slice(0, 10) < today; return <li key={r.entity + r._id} className="border-b last:border-0"><Link href={`/e/${r.entity}/${r._id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 hover:bg-brand-soft/60"><span className="min-w-0"><span className="block truncate font-semibold">{r.title}</span><span className="text-[13px] text-ink-2">{r.kind} · <span className="ref">{r.no}</span></span></span><span className="shrink-0 text-right">{r.priority && ['High', 'Critical'].includes(r.priority) ? <Badge>{r.priority}</Badge> : <Badge>{r.status}</Badge>}<span className={cx('num mt-0.5 block text-[13px]', late ? 'font-semibold text-bad' : 'text-ink-2')}>{r.due ? `${late ? 'Late, ' : ''}${fmtDate(r.due)}` : 'No date'}</span></span></Link></li>; })}</ul>;
}
