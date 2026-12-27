'use client';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { ArrowRight, Fingerprint, Plus, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useApp } from '@/components/app-context';
import { BarList, FinanceChart } from '@/components/charts';
import { FieldInput } from '@/components/fields';
import { Icon } from '@/components/icon';
import { TaskRows } from '@/components/task-rows';
import { Card, Empty, ErrorNote, Menu, Meter, Skeleton, Table, Td, Th, cx, Badge } from '@/components/ui';
import { QUICK } from '@/config/nav';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum, fmtShort } from '@/lib/format';

export default function Dashboard() {
  const app = useApp(), sp = useSearchParams(), router = useRouter(), q = Object.fromEntries(sp), client = app.me.role === 'client', { data: d, error, reload } = useApi(`data/dashboard${qs(q)}`), { data: tasks } = useApi(app.me.role === 'auditor' ? null : 'data/tasks');
  const set = (x: Doc) => router.replace(`/dashboard${qs({ ...q, ...x })}`, { scroll: false }), hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' })), quick = QUICK.filter((x) => app.can(x.entity, 'create')).slice(0, 6), fin = d?.charts.finance;
  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[25px] leading-tight font-bold tracking-[-.01em]">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {/^.{1,2}\.?$/.test(app.me.name.split(' ')[0]) ? app.me.name : app.me.name.split(' ')[0]}</h1><p className="mt-1 text-ink-2">{fmtDate(new Date().toISOString())}</p></div>
        <div className="flex flex-wrap gap-2">
          {app.me.employee && ['site', 'tech', 'pm', 'store'].includes(app.me.role) && <Link className="btn" href="/attendance"><Fingerprint size={16} />Check in / out</Link>}
          {client && <Link className="btn btn-primary" href="/e/tickets/new"><Plus size={17} />Raise a complaint</Link>}
          {(fin || d?.charts.projects) && <Menu className="w-80 !overflow-visible p-4" button={<><SlidersHorizontal size={16} />Filter</>}>{() => <div className="space-y-3"><div><span className="mb-1 block font-semibold">Project</span><FieldInput f={{ key: 'project', label: 'Project', type: 'ref', ref: 'projects' }} doc={{}} value={q.project ?? null} onChange={(v) => set({ project: v })} /></div><div className="grid grid-cols-2 gap-2"><label className="block"><span className="mb-1 block font-semibold">From</span><input type="date" className="input" value={q.from ?? d?.from ?? ''} onChange={(e) => set({ from: e.target.value })} /></label><label className="block"><span className="mb-1 block font-semibold">To</span><input type="date" className="input" value={q.to ?? d?.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></label></div></div>}</Menu>}
        </div>
      </header>
      {!client && quick.length > 0 && <nav aria-label="Create" className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">{quick.map((x) => <Link key={x.entity} href={`/e/${x.entity}/new`} className="btn max-sm:!justify-start"><span className="text-brand"><Icon name={x.icon} size={17} /></span>{x.label}</Link>)}</nav>}
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <div className="card"><Skeleton rows={8} /></div> : (
        <div className="space-y-4">
          <Figures kpis={d.kpis} />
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
const ICON: Record<string, string> = { projects: 'HardHat', tenders: 'Gavel', mb: 'Ruler', dprPending: 'ClipboardCheck', late: 'HardHat', ncr: 'ClipboardCheck', tickets: 'TicketCheck', cOpen: 'TicketCheck', cConfirm: 'TicketCheck', cApprove: 'Wrench', cDue: 'IndianRupee', pipeline: 'Target', sla: 'TicketCheck', amcs: 'ShieldCheck', pmdue: 'ShieldCheck', myWo: 'Wrench', doneWo: 'ClipboardCheck', mr: 'ShoppingCart', po: 'ShoppingCart', low: 'Boxes', match: 'IndianRupee', emp: 'IdCard', present: 'IdCard', leave: 'IdCard', followups: 'Target' };
/** Money reads as one band; work in hand sits below it as tiles, and a tile takes colour only when it needs action. */
function Figures({ kpis }: { kpis: Doc[] }) {
  const cash = kpis.filter((k) => k.format === 'money'), money = cash.length > 1 ? cash : [], work = kpis.filter((k) => !money.includes(k)); // one lone amount is just another tile
  return (
    <section aria-label="Key figures" className="space-y-3">
      {money.length > 0 && <div className={cx('grid overflow-hidden rounded-xl bg-rail text-rail-ink', 'grid-cols-2', money.length > 3 ? 'xl:grid-cols-4' : money.length > 2 && 'lg:grid-cols-3')}>{money.map((k) => { const bad = k.tone && k.value > 0; return <Link key={k.key} href={k.href} title={fmtMoney(k.value)} className="min-w-0 px-4 py-4 shadow-[0_0_0_.5px_var(--rail-line)] hover:bg-rail-2 sm:px-5"><span className="flex items-center gap-1.5 text-rail-ink-2">{bad && <TriangleAlert size={15} className="shrink-0 text-mark" />}<span className="truncate">{k.label}</span></span><span className="num mt-1 block text-[clamp(22px,2.4vw,30px)] leading-tight font-bold tracking-[-.02em]">{fmtShort(k.value)}</span></Link>; })}</div>}
      {work.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">{work.map((k) => { const bad = k.tone && k.value > 0; return <Link key={k.key} href={k.href} className={cx('card flex min-w-0 flex-col justify-between gap-2 px-4 py-3.5 hover:border-brand', bad && (k.tone === 'bad' ? '!border-transparent !bg-bad-soft' : '!border-transparent !bg-warn-soft'))}><span className="flex items-start justify-between gap-2 leading-snug text-ink-2">{k.label}<span className={cx('shrink-0', bad ? (k.tone === 'bad' ? 'text-bad' : 'text-warn') : 'text-brand')}>{bad ? <TriangleAlert size={18} aria-label="Needs attention" /> : <Icon name={ICON[k.key] ?? 'LayoutDashboard'} />}</span></span><span className={cx('num text-[28px] leading-none font-bold tracking-[-.02em]', bad && (k.tone === 'bad' ? 'text-bad' : 'text-warn'))}>{k.format === 'money' ? fmtShort(k.value) : fmtNum(k.value)}</span></Link>; })}</div>}
    </section>
  );
}
const TaskCard = ({ tasks, client }: { tasks: Doc; client: boolean }) => <Card title={client ? 'Waiting for you' : 'My tasks'} pad={false} action={tasks.rows.length > 6 && <Link className="link inline-flex items-center gap-1 text-[13px]" href="/tasks">All {tasks.rows.length}<ArrowRight size={14} /></Link>}>{tasks.rows.length ? <TaskRows rows={tasks.rows.slice(0, 6)} today={tasks.today} /> : <Empty title="You are up to date" />}</Card>;
function ProjectRows({ rows }: { rows: Doc[] }) {
  const money = rows.some((r) => r.budget !== undefined);
  return <Table head={<><Th>Project</Th><Th>Progress, plan marked</Th><Th>Finish</Th>{money && <><Th r>Cost</Th><Th r>Margin</Th></>}</>}>{rows.map((r) => <tr key={r._id} className="border-b last:border-0"><Td className="min-w-40"><Link className="link" href={`/e/projects/${r._id}`}>{r.name}</Link><span className="mt-0.5 flex items-center gap-2"><Badge>{r.status}</Badge>{r.late > 0 && <Link href={`/e/tasks?status=Not Started,In Progress&f.project=${r._id}&sort=plannedFinish&dir=asc`} className="text-[13px] font-medium text-bad">{r.late} late</Link>}</span></Td><Td className="min-w-32"><span className="num mb-1.5 block"><b>{fmtNum(Math.round(r.progress))}%</b> <span className="text-ink-2">of {r.planned}%</span></span><Meter value={r.progress} plan={r.planned} /></Td><Td className="num whitespace-nowrap">{fmtDate(r.endDate)}</Td>{money && <><Td r>{fmtShort(r.cost)}<span className="block text-ink-2">of {fmtShort(r.budget)}</span></Td><Td r className={r.margin < 0 ? 'text-bad' : ''}>{fmtShort(r.margin)}</Td></>}</tr>)}</Table>;
}
