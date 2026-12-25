'use client';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowRight, Fingerprint, Plus, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useApp } from '@/components/app-context';
import { BarList, FinanceChart } from '@/components/charts';
import { FieldInput } from '@/components/fields';
import { TaskRows } from '@/components/task-rows';
import { Card, Empty, ErrorNote, Menu, Meter, Skeleton, Table, Td, Th, cx, Badge } from '@/components/ui';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum, fmtShort } from '@/lib/format';

const QUICK: [string, string][] = [['leads', 'New lead'], ['dprs', 'Daily report'], ['measurements', 'Measurement'], ['materialRequests', 'Material request'], ['tickets', 'Log complaint'], ['workOrders', 'Work order'], ['expenses', 'Expense claim'], ['leaves', 'Leave request']];
export default function Dashboard() {
  const app = useApp(), sp = useSearchParams(), router = useRouter(), q = Object.fromEntries(sp), client = app.me.role === 'client', { data: d, error, reload } = useApi(`data/dashboard${qs(q)}`), { data: tasks } = useApi(app.me.role === 'auditor' ? null : 'data/tasks');
  const set = (x: Doc) => router.replace(`/dashboard${qs({ ...q, ...x })}`, { scroll: false }), hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' })), quick = QUICK.filter(([k]) => app.can(k, 'create')).slice(0, 5), fin = d?.charts.finance;
  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[23px] leading-tight font-bold tracking-[-.01em]">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {/^.{1,2}\.?$/.test(app.me.name.split(' ')[0]) ? app.me.name : app.me.name.split(' ')[0]}</h1><p className="mt-1 text-ink-2">{fmtDate(new Date().toISOString())}</p></div>
        <div className="flex flex-wrap gap-2">
          {app.me.employee && ['site', 'tech', 'pm', 'store'].includes(app.me.role) && <Link className="btn" href="/attendance"><Fingerprint size={16} />Check in / out</Link>}
          {client ? <Link className="btn btn-primary" href="/e/tickets/new"><Plus size={17} />Raise a complaint</Link> : quick.length > 0 && <Menu btn="btn btn-primary" button={<><Plus size={17} />Create</>}><ul>{quick.map(([k, l]) => <li key={k}><Link className="flex min-h-9 items-center rounded-md px-2.5 font-medium hover:bg-sunken" href={`/e/${k}/new`}>{l}</Link></li>)}</ul></Menu>}
          {(fin || d?.charts.projects) && <Menu className="w-80 !overflow-visible p-4" button={<><SlidersHorizontal size={16} />Filter</>}>{() => <div className="space-y-3"><div><span className="mb-1 block font-semibold">Project</span><FieldInput f={{ key: 'project', label: 'Project', type: 'ref', ref: 'projects' }} doc={{}} value={q.project ?? null} onChange={(v) => set({ project: v })} /></div><div className="grid grid-cols-2 gap-2"><label className="block"><span className="mb-1 block font-semibold">From</span><input type="date" className="input" value={q.from ?? d?.from ?? ''} onChange={(e) => set({ from: e.target.value })} /></label><label className="block"><span className="mb-1 block font-semibold">To</span><input type="date" className="input" value={q.to ?? d?.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></label></div></div>}</Menu>}
        </div>
      </header>
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <div className="card"><Skeleton rows={8} /></div> : (
        <div className="space-y-4">
          {d.kpis.length > 0 && <section aria-label="Key figures" className="card grid grid-cols-2 gap-px overflow-hidden md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">{d.kpis.map((k: Doc) => { const bad = k.tone && k.value > 0; return <Link key={k.key} href={k.href} className="group min-w-0 px-4 shadow-[0_0_0_1px_var(--line)] py-3.5 hover:bg-sunken"><span className="flex items-center gap-1.5 text-ink-2">{bad && <TriangleAlert size={14} className={k.tone === 'bad' ? 'text-bad' : 'text-warn'} />}<span className="truncate">{k.label}</span></span><span title={k.format === 'money' ? fmtMoney(k.value) : undefined} className={cx('num mt-0.5 block text-[24px] leading-8 font-bold tracking-[-.02em]', bad && (k.tone === 'bad' ? 'text-bad' : 'text-warn'))}>{k.format === 'money' ? fmtShort(k.value) : fmtNum(k.value)}</span></Link>; })}</section>}
          {(() => {
            const task = tasks && <TaskCard key="t" tasks={tasks} client={client} />, left = [fin && <Card key="f" title="Revenue and cost"><FinanceChart rows={fin} /></Card>, d.charts.projects?.length > 0 && <Card key="p" title="Running projects" pad={false} action={<Link className="link text-[13px]" href="/e/projects">All projects</Link>}><ProjectRows rows={d.charts.projects} /></Card>].filter(Boolean);
            const right = [d.charts.pipeline && <Card key="l" title="Lead pipeline"><BarList rows={d.charts.pipeline} money /></Card>, d.charts.tickets && <Card key="c" title={client ? 'Your complaints by stage' : 'Open complaints by stage'}><BarList rows={d.charts.tickets} /></Card>].filter(Boolean);
            if (task) (left.length ? right : left).unshift(task);
            return <div className={cx('grid items-start gap-4', left.length > 0 && right.length > 0 && 'xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]')}>{[left, right].map((x, i) => x.length > 0 && <div key={i} className="min-w-0 space-y-4">{x}</div>)}</div>;
          })()}
        </div>
      )}
    </>
  );
}
const TaskCard = ({ tasks, client }: { tasks: Doc; client: boolean }) => <Card title={client ? 'Waiting for you' : 'My tasks'} pad={false} action={tasks.rows.length > 6 && <Link className="link inline-flex items-center gap-1 text-[13px]" href="/tasks">All {tasks.rows.length}<ArrowRight size={14} /></Link>}>{tasks.rows.length ? <TaskRows rows={tasks.rows.slice(0, 6)} today={tasks.today} /> : <Empty title="You are up to date" />}</Card>;
function ProjectRows({ rows }: { rows: Doc[] }) {
  const money = rows.some((r) => r.budget !== undefined);
  return <Table head={<><Th>Project</Th><Th>Progress, plan marked</Th><Th>Finish</Th>{money && <><Th r>Cost</Th><Th r>Margin</Th></>}</>}>{rows.map((r) => <tr key={r._id} className="border-b last:border-0"><Td className="min-w-40"><Link className="link" href={`/e/projects/${r._id}`}>{r.name}</Link><span className="mt-0.5 flex items-center gap-2"><Badge>{r.status}</Badge>{r.late > 0 && <Link href={`/e/tasks?status=Not Started,In Progress&f.project=${r._id}&sort=plannedFinish&dir=asc`} className="text-[13px] font-medium text-bad">{r.late} late</Link>}</span></Td><Td className="min-w-32"><span className="num mb-1.5 block"><b>{fmtNum(Math.round(r.progress))}%</b> <span className="text-ink-2">of {r.planned}%</span></span><Meter value={r.progress} plan={r.planned} /></Td><Td className="num whitespace-nowrap">{fmtDate(r.endDate)}</Td>{money && <><Td r>{fmtShort(r.cost)}<span className="block text-ink-2">of {fmtShort(r.budget)}</span></Td><Td r className={r.margin < 0 ? 'text-bad' : ''}>{fmtShort(r.margin)}</Td></>}</tr>)}</Table>;
}
