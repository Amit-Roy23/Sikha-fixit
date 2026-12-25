'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Doc } from '@/config/types';
import { fmtMoney, fmtMonth, fmtShort } from '@/lib/format';
import { Button, Table, Td, Th } from './ui';

function useWidth() { const ref = useRef<HTMLDivElement>(null), [w, set] = useState(0); useEffect(() => { const o = new ResizeObserver(([x]) => set(x.contentRect.width)); if (ref.current) o.observe(ref.current); return () => o.disconnect(); }, []); return [ref, w] as const; }
const nice = (m: number) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= m)!; };

/** Revenue and cost side by side by month, one shared axis. */
export function FinanceChart({ rows }: { rows: { month: string; revenue: number; cost: number }[] }) {
  const [ref, w] = useWidth(), [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false), H = 230, L = 62, B = 26, T = 10;
  const max = nice(Math.max(1, ...rows.flatMap((r) => [r.revenue, r.cost]))), min = Math.min(0, ...rows.flatMap((r) => [r.revenue, r.cost])), lo = min < 0 ? -nice(-min) : 0, y = (v: number) => T + ((max - v) / (max - lo)) * (H - T - B), band = (w - L) / rows.length, bw = Math.max(3, Math.min(24, band / 2 - 5)), z = y(0);
  const bar = (x: number, v: number) => { const a = y(v), h = Math.abs(a - z), r = Math.min(4, h, bw / 2); return v >= 0 ? `M${x} ${z}V${a + r}q0-${r} ${r}-${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${z}z` : `M${x} ${z}V${a - r}q0 ${r} ${r} ${r}h${bw - 2 * r}q${r} 0 ${r}-${r}V${z}z`; };
  const ticks = [...(lo < 0 ? [lo] : []), 0, max / 2, max], r = at !== null ? rows[at] : null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-1"><span className="flex items-center gap-2"><i className="size-2.5 rounded-[2px] bg-[var(--s1)]" />Revenue</span><span className="flex items-center gap-2"><i className="size-2.5 rounded-[2px] bg-[var(--s2)]" />Cost</span><Button size="sm" kind="ghost" className="ml-auto" onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show table'}</Button></div>
      {table ? <Table head={<><Th>Month</Th><Th r>Revenue</Th><Th r>Cost</Th><Th r>Margin</Th></>}>{rows.map((x) => <tr key={x.month} className="border-b last:border-0"><Td>{fmtMonth(x.month)}</Td><Td r>{fmtMoney(x.revenue)}</Td><Td r>{fmtMoney(x.cost)}</Td><Td r>{fmtMoney(x.revenue - x.cost)}</Td></tr>)}</Table> : (
        <div ref={ref} className="relative" onMouseLeave={() => setAt(null)}>
          {w > 0 && <svg width={w} height={H} role="img" aria-label="Revenue and cost by month">
            {ticks.map((t) => <g key={t}><line x1={L} x2={w} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--line-strong)' : 'var(--grid)'} /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--ink-3)">{fmtShort(t)}</text></g>)}
            {rows.map((x, i) => { const cx = L + band * i + band / 2; return <g key={x.month}>{at === i && <rect x={L + band * i} y={T} width={band} height={H - T - B} fill="var(--sunken)" />}<path d={bar(cx - bw - 1, x.revenue)} fill="var(--s1)" /><path d={bar(cx + 1, x.cost)} fill="var(--s2)" />{(rows.length <= 8 || i % Math.ceil(rows.length / 8) === 0) && <text x={cx} y={H - 7} textAnchor="middle" fontSize="12" fill="var(--ink-3)">{fmtMonth(x.month).slice(0, 3)} {x.month.slice(2, 4)}</text>}<rect x={L + band * i} y={0} width={band} height={H} fill="transparent" tabIndex={0} aria-label={`${fmtMonth(x.month)}: revenue ${fmtMoney(x.revenue)}, cost ${fmtMoney(x.cost)}`} onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} style={{ outline: 'none' }} /></g>; })}
          </svg>}
          {r && at !== null && <div role="status" className="menu pointer-events-none absolute top-1 z-10 w-52 p-3" style={{ left: Math.min(Math.max(0, L + band * at + band / 2 - 104), Math.max(0, w - 208)) }}><p className="mb-1 font-bold">{fmtMonth(r.month)}</p><p className="flex justify-between"><span className="text-ink-2">Revenue</span><span className="num font-semibold">{fmtMoney(r.revenue)}</span></p><p className="flex justify-between"><span className="text-ink-2">Cost</span><span className="num font-semibold">{fmtMoney(r.cost)}</span></p><p className="mt-1 flex justify-between border-t pt-1"><span className="text-ink-2">Margin</span><span className="num font-semibold">{fmtMoney(r.revenue - r.cost)}</span></p></div>}
        </div>)}
    </div>
  );
}
/** Horizontal bars, one measure; every row opens its filtered list. */
export function BarList({ rows, money }: { rows: Doc[]; money?: boolean }) {
  const v = (r: Doc) => (money ? r.value : r.count), max = Math.max(1, ...rows.map(v));
  return <ul className="space-y-1">{rows.map((r) => <li key={r.label}><Link href={r.href} title={`${r.label}: ${r.count}${money ? `, ${fmtMoney(r.value)}` : ''}`} className="grid min-h-9 grid-cols-[118px_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-1.5 hover:bg-sunken"><span className="truncate">{r.label}</span><span className="h-3"><i className="block h-full rounded-r-[4px] bg-[var(--s1)]" style={{ width: `${(v(r) / max) * 100}%`, minWidth: v(r) ? 3 : 0 }} /></span><span className="num text-right font-semibold">{r.count}{money && <span className="ml-2 font-normal text-ink-2">{fmtShort(r.value)}</span>}</span></Link></li>)}</ul>;
}
