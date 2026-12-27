'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApp } from '@/components/app-context';
import { useProject } from '@/components/project-pick';
import { Empty, ErrorNote, PageHead, Skeleton, Table, Td, Th, Badge, Card, cx } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { addDays, addMonths, daysBetween, fmtDate, fmtMonth, fmtNum } from '@/lib/format';

export default function Gantt() {
  const app = useApp(), { id, finding, pick } = useProject(), { data: d, error, reload } = useApi(id ? `data/gantt?project=${id}` : null), [zoom, setZoom] = useState(5), rows: Doc[] = d?.rows ?? [];
  const dates = rows.flatMap((r) => [r.plannedStart, r.plannedFinish, r.baselineStart, r.baselineFinish, r.forecastFinish, r.actualFinish]).filter(Boolean).sort(), a = dates.length ? addDays([dates[0], d.project.startDate].sort()[0], -3) : '', z = dates.length ? addDays([dates.at(-1)!, d.project.endDate, d.today].sort().at(-1)!, 6) : '', W = a ? (daysBetween(a, z) + 1) * zoom : 0, x = (v: string) => daysBetween(a, v) * zoom, R = 38;
  const months: { m: string; x: number }[] = []; if (a) for (let m = a.slice(0, 7) + '-01'; m <= z; m = addMonths(m, 1)) months.push({ m: m.slice(0, 7), x: Math.max(0, x(m)) });
  return (
    <>
      <PageHead title="Gantt & milestones" sub={d ? `${d.project.name}: ${fmtDate(d.project.startDate)} to ${fmtDate(d.project.endDate)}. ${d.project.baselineAt ? 'Baseline is frozen.' : 'No baseline set yet.'}` : 'Plan, baseline, actual progress and critical path.'}>{pick}<select className="input !w-auto" aria-label="Zoom" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}><option value={14}>Days</option><option value={5}>Weeks</option><option value={2}>Months</option></select>{id && app.can('tasks', 'create') && <Link className="btn btn-primary" href={`/e/tasks/new?project=${id}`}>New activity</Link>}</PageHead>
      {error ? <ErrorNote error={error} retry={reload} /> : finding ? <div className="card"><Skeleton /></div> : !id ? <div className="card"><Empty title="Choose a project" /></div> : !d ? <Skeleton /> : !rows.length ? <div className="card"><Empty title="No activities yet">Add work packages, activities and milestones to build the schedule.</Empty></div> : (
        <div className="space-y-4">
          <section className="card overflow-hidden">
            <ul className="flex flex-wrap gap-x-5 gap-y-1 border-b px-4 py-2.5 text-[13px] text-ink-2"><li className="flex items-center gap-2"><i className="h-2.5 w-5 rounded-sm bg-[var(--s1)]" />Planned, darker part done</li><li className="flex items-center gap-2"><i className="h-2.5 w-5 rounded-sm bg-[var(--s2)]" />Critical path</li><li className="flex items-center gap-2"><i className="h-1 w-5 bg-ink-3" />Baseline</li><li className="flex items-center gap-2"><i className="size-2.5 rotate-45 bg-ink" />Milestone</li><li className="flex items-center gap-2"><i className="h-3.5 w-0.5 bg-[var(--st-critical)]" />Today</li></ul>
            <div className="flex">
              <div className="w-[150px] shrink-0 border-r sm:w-[290px]"><div className="h-9 border-b" />{rows.map((r) => <Link key={r._id} href={`/e/tasks/${r._id}`} title={r.title} style={{ height: R, paddingLeft: 12 + Math.min(3, String(r.code).split('.').length - 1) * 12 }} className={cx('flex items-center gap-2 border-b pr-2 last:border-0 hover:bg-sunken', r.kind === 'Work Package' && 'font-bold')}><span className="ref text-ink-2">{r.code}</span><span className="truncate">{r.title}</span></Link>)}</div>
              <div className="scroll-x flex-1"><svg className="min-w-full" width={Math.max(W, 300)} height={36 + rows.length * R} role="img" aria-label={`Schedule of ${rows.length} activities`}>
                {months.map((m) => <g key={m.m}><line x1={m.x} x2={m.x} y1={0} y2="100%" stroke="var(--grid)" /><text x={m.x + 6} y={22} fontSize="12" fill="var(--ink-2)">{fmtMonth(m.m).slice(0, 3)} {m.m.slice(2, 4)}</text></g>)}
                <line x1={0} x2="100%" y1={35.5} y2={35.5} stroke="var(--line)" />
                {rows.map((r, i) => { const y = 36 + i * R, s = x(r.plannedStart), w = Math.max(3, (daysBetween(r.plannedStart, r.plannedFinish) + 1) * zoom), col = r.critical ? 'var(--s2)' : 'var(--s1)', tip = `${r.code} ${r.title}\n${fmtDate(r.plannedStart)} – ${fmtDate(r.plannedFinish)} (${r.duration} days)\n${fmtNum(r.progress || 0)}% done${r.float !== null ? `, float ${r.float} days` : ''}${r.forecastFinish ? `\nForecast ${fmtDate(r.forecastFinish)}` : ''}`; return (
                  <g key={r._id}><title>{tip}</title><line x1={0} x2="100%" y1={y + R - 0.5} y2={y + R - 0.5} stroke="var(--grid)" />
                    {r.baselineStart && r.kind !== 'Milestone' && <rect x={x(r.baselineStart)} y={y + 28} width={Math.max(2, (daysBetween(r.baselineStart, r.baselineFinish) + 1) * zoom)} height={3} fill="var(--ink-3)" />}
                    {r.kind === 'Milestone' ? <rect x={s - 6} y={y + 12} width={12} height={12} transform={`rotate(45 ${s} ${y + 18})`} fill={r.status === 'Completed' ? 'var(--st-good)' : 'var(--ink)'} /> : r.kind === 'Work Package' ? <path d={`M${s} ${y + 13}h${w}v10l-4-5h${8 - w}l-4 5z`} fill="var(--ink-2)" /> : <><rect x={s} y={y + 10} width={w} height={14} rx={4} fill={col} opacity={0.38} /><rect x={s} y={y + 10} width={(w * Math.min(100, r.progress || 0)) / 100} height={14} rx={4} fill={col} /></>}
                    <rect x={0} y={y} width="100%" height={R} fill="transparent" />
                  </g>); })}
                {d.today >= a && d.today <= z && <line x1={x(d.today) + zoom / 2} x2={x(d.today) + zoom / 2} y1={26} y2="100%" stroke="var(--st-critical)" strokeWidth={1.5} />}
              </svg></div>
            </div>
          </section>
          <Card title="Milestones and late activities" pad={false}><Table head={<><Th>Activity</Th><Th>Owner</Th><Th>Planned finish</Th><Th>Forecast</Th><Th>Delay reason and recovery</Th><Th>Status</Th></>}>{rows.filter((r) => r.kind === 'Milestone' || r.overdue || r.delayReason).map((r) => <tr key={r._id} className="border-t"><Td><Link className="link" href={`/e/tasks/${r._id}`}>{r.code} {r.title}</Link></Td><Td>{d.refs[r.owner]?.label}</Td><Td className={cx('num', r.overdue && 'font-semibold text-bad')}>{fmtDate(r.plannedFinish)}</Td><Td className="num">{fmtDate(r.forecastFinish)}</Td><Td className="max-w-md">{[r.delayReason, r.recovery].filter(Boolean).join(' → ') || '–'}</Td><Td><Badge>{r.status}</Badge></Td></tr>)}</Table></Card>
        </div>)}
    </>
  );
}
