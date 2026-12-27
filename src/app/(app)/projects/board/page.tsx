'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAction } from '@/components/actions';
import { useApp } from '@/components/app-context';
import { useProject } from '@/components/project-pick';
import { Button, Empty, ErrorNote, Meter, PageHead, Skeleton, cx } from '@/components/ui';
import { getEntity } from '@/config';
import type { Action, Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtDate, fmtNum } from '@/lib/format';

const COLS = ['Not Started', 'In Progress', 'On Hold', 'Completed'], MOVE: Record<string, Record<string, string>> = { 'Not Started': { 'In Progress': 'start', 'On Hold': 'hold' }, 'In Progress': { Completed: 'complete', 'On Hold': 'hold' }, 'On Hold': { 'In Progress': 'start' }, Completed: { 'In Progress': 'reopen' } };
export default function Board() {
  const app = useApp(), { id, finding, pick } = useProject(), { data: d, error, reload } = useApi(id ? `data/gantt?project=${id}` : null), [drag, setDrag] = useState<Doc | null>(null), [over, setOver] = useState(''), [mine, setMine] = useState(false), e = getEntity('tasks')!, [pick2, setPick] = useState<Doc>(), [next, setNext] = useState<Action>(), act = useAction(e, pick2, reload);
  const rows: Doc[] = (d?.rows ?? []).filter((r: Doc) => r.kind !== 'Work Package' && (!mine || r.owner === app.me.id)), may = app.can('tasks', 'act');
  const move = (t: Doc, to: string) => { const k = MOVE[t.status]?.[to]; if (!k) return app.toast(`${t.code} cannot move from ${t.status} to ${to}.`, 'bad'); const a = e.actions.find((x) => x.key === k)!; setPick(t); setNext(a); };
  // Runs after the chosen card has become the active record.
  useEffect(() => { if (next && pick2) { setNext(undefined); act.start(next); } }); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <PageHead title="Task board" sub="Drag a card, or use its buttons, to change the status.">{pick}<label className="btn"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={mine} onChange={(x) => setMine(x.target.checked)} />Only mine</label>{id && app.can('tasks', 'create') && <Link className="btn btn-primary" href={`/e/tasks/new?project=${id}`}><Plus size={17} />New activity</Link>}</PageHead>
      {act.dialog}
      {error ? <ErrorNote error={error} retry={reload} /> : finding ? <div className="card"><Skeleton /></div> : !id ? <div className="card"><Empty title="Choose a project" /></div> : !d ? <Skeleton /> : (
        <div className="scroll-x -mx-4 grid snap-x auto-cols-[minmax(236px,1fr)] grid-flow-col gap-3 px-4 sm:mx-0 sm:px-0">{COLS.map((c) => { const list = rows.filter((r) => r.status === c); return (
          <section key={c} aria-label={c} onDragOver={(x) => { if (drag && MOVE[drag.status]?.[c]) { x.preventDefault(); setOver(c); } }} onDragLeave={() => setOver('')} onDrop={() => { setOver(''); if (drag) move(drag, c); setDrag(null); }} className={cx('min-h-64 snap-start rounded-xl bg-sunken p-2.5', over === c && 'outline-2 outline-brand')}>
            <h2 className="mb-2.5 flex justify-between px-1.5 font-bold">{c}<span className="num font-medium text-ink-3">{list.length}</span></h2>
            <ul className="space-y-2">{list.map((t) => <li key={t._id} draggable={may} onDragStart={() => setDrag(t)} onDragEnd={() => setDrag(null)} className={cx('card p-3', may && 'cursor-grab', drag?._id === t._id && 'opacity-50')}>
              <Link className="font-semibold hover:underline" href={`/e/tasks/${t._id}`}><span className="ref mr-1.5 text-ink-2">{t.code}</span>{t.title}</Link>
              <p className={cx('mt-1.5 text-[13px]', t.overdue ? 'font-semibold text-bad' : 'text-ink-2')}>{t.overdue ? 'Late, due ' : 'Due '}{fmtDate(t.plannedFinish)}{t.critical && !t.overdue && ' · critical path'}</p>
              <p className="text-[13px] text-ink-2">{d.refs[t.owner]?.label ?? 'No owner'}</p>
              <div className="mt-2 flex items-center gap-2"><Meter value={t.progress || 0} /><span className="num text-[13px]">{fmtNum(t.progress || 0)}%</span></div>
              {may && <span className="mt-2.5 flex flex-wrap gap-1.5">{Object.entries(MOVE[c] ?? {}).filter(([, k]) => k !== 'reopen' || app.is('pm', 'director')).map(([to, k]) => <Button key={k} size="sm" className="!min-h-8 !px-2.5" onClick={() => move(t, to)}>{e.actions.find((a) => a.key === k)!.label}</Button>)}</span>}
            </li>)}</ul>
            {!list.length && <p className="px-1.5 text-ink-3">No activities</p>}
          </section>); })}</div>)}
    </>
  );
}
