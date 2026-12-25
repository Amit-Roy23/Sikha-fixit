'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { useApp } from '@/components/app-context';
import { FieldInput } from '@/components/fields';
import { Badge, Button, Card, Empty, ErrorNote, PageHead, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtDate, fmtNum, nowTime } from '@/lib/format';
import { getGeo, send, useQueue } from '@/lib/offline';

export default function Attendance() {
  const app = useApp(), { data: d, error, reload } = useApi('data/attendance'), queue = useQueue(), [busy, setBusy] = useState(false), [project, setProject] = useState<string | null>(null), [clock, setClock] = useState('');
  useEffect(() => { const f = () => setClock(nowTime()); f(); const t = setInterval(f, 5000); return () => clearInterval(t); }, []);
  const waiting = queue.filter((q) => q.path === 'data/attendance' && !q.error).map((q) => q.body), inTime = d?.today?.inTime ?? (waiting.find((w) => w.kind === 'in') ? nowTime(new Date(waiting.find((w) => w.kind === 'in')!.at)) : null), outW = waiting.find((w) => w.kind === 'out'), outTime = outW ? nowTime(new Date(outW.at)) : d?.today?.outTime;
  async function mark(kind: 'in' | 'out') {
    if (kind === 'out' && outTime && !(await app.confirm(`You already checked out at ${outTime}. Replace it with the current time?`, 'Replace'))) return; setBusy(true);
    try { const at = new Date().toISOString(), geo = await getGeo(), r = await send('data/attendance', { kind, at, geo, project: kind === 'in' ? project : null, offline: !navigator.onLine }, { label: kind === 'in' ? 'Check-in' : 'Check-out', doc: { entity: 'attendance', id: `att-${app.me.id}` } }); app.toast(r.queued ? 'Saved on this device. It will be sent when you are online.' : r.message); reload(); } catch (e: any) { app.toast(e.message, 'bad'); } finally { setBusy(false); }
  }
  if (error && !d) return <ErrorNote error={error} retry={reload} />; if (!d) return <Skeleton />;
  if (!d.linked) return <div className="card"><Empty title="Attendance is not set up for your login">Ask the administrator to link your login to your employee record under Users.</Empty></div>;
  return (
    <>
      <PageHead title="Check in / out" sub={`${d.name}, ${fmtDate(new Date().toISOString())}`}><Link className="btn" href="/e/leaves/new">Request leave</Link><Link className="btn" href="/e/attendanceCorrections/new">Correct attendance</Link></PageHead>
      <div className="grid items-start gap-4 lg:grid-cols-[380px_1fr]">
        <div className="space-y-4">
          <section className="card p-5 text-center"><p className="num text-[46px] leading-none font-bold tracking-[-.02em]">{clock}</p>
            <dl className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-lg bg-sunken p-3"><dt className="text-ink-2">In</dt><dd className="num text-lg font-bold">{inTime ?? '–'}</dd></div><div className="rounded-lg bg-sunken p-3"><dt className="text-ink-2">Out</dt><dd className="num text-lg font-bold">{outTime ?? '–'}</dd></div></dl>
            {!inTime && <div className="mt-4 text-left"><span className="mb-1 block font-semibold">Project or site (optional)</span><FieldInput f={{ key: 'project', label: 'Project', type: 'ref', ref: 'projects' }} doc={{}} value={project} onChange={setProject} /></div>}
            <Button kind={outTime ? undefined : 'primary'} className="mt-5 !min-h-13 w-full text-base" busy={busy} onClick={() => mark(inTime ? 'out' : 'in')}>{inTime ? <LogOut size={19} /> : <LogIn size={19} />}{inTime ? (outTime ? 'Update check-out' : 'Check out') : 'Check in'}</Button>
            <p className="mt-3 text-[13px] text-ink-2">Your location is recorded at check-in and check-out if you allow it.</p>
          </section>
          <Card title="Leave balance this year"><dl className="grid grid-cols-3 gap-2 text-center">{d.leave.map((l: Doc) => <div key={l.type}><dd className="num text-xl font-bold">{fmtNum(l.left)}</dd><dt className="text-[13px] text-ink-2">{l.type} of {l.total}</dt></div>)}</dl></Card>
        </div>
        <Card title="This month" pad={false}>{!d.days.length ? <Empty title="No attendance this month yet" /> : <Table head={<><Th>Date</Th><Th>In</Th><Th>Out</Th><Th r>Hours</Th><Th>Status</Th></>}>{d.days.map((x: Doc) => <tr key={x.date} className="border-b last:border-0"><Td className="num">{fmtDate(x.date)}</Td><Td className="num">{x.inTime ?? '–'}</Td><Td className="num">{x.outTime ?? '–'}</Td><Td r>{fmtNum(x.hours)}</Td><Td><Badge>{x.status}</Badge></Td></tr>)}</Table>}</Card>
      </div>
    </>
  );
}
