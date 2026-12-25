'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useAction } from '@/components/actions';
import { useApp } from '@/components/app-context';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, Empty, ErrorNote, PageHead, Skeleton, Tabs, cx } from '@/components/ui';
import { getEntity } from '@/config';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum } from '@/lib/format';

export default function Renewals() {
  const { data: d, error, reload } = useApi('data/renewals'), [tab, setTab] = useState('due'), rows: Doc[] = d?.rows ?? [], f: Record<string, (r: Doc) => boolean> = { due: (r) => r.daysLeft <= 90 && !r.renewedBy, risk: (r) => r.risk !== 'Low' && !r.renewedBy, all: () => true }, list = rows.filter(f[tab]).sort((a, b) => a.daysLeft - b.daysLeft);
  return (
    <>
      <PageHead title="Renewal review" sub="Contract health from preventive visits, complaints, SLA, feedback and payments, so you can plan the renewal in time." />
      <Tabs value={tab} onChange={setTab} tabs={[['due', 'Ending in 90 days'], ['risk', 'At risk'], ['all', 'All contracts']].map(([key, label]) => ({ key, label, count: rows.filter(f[key]).length }))} />
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : !list.length ? <div className="card"><Empty title="No contracts here">{tab === 'due' ? 'No active contract ends in the next 90 days.' : undefined}</Empty></div> : <div className="space-y-3">{list.map((r) => <Row key={r._id} r={r} />)}</div>}
    </>
  );
}
function Row({ r }: { r: Doc }) {
  const app = useApp(), router = useRouter(), e = getEntity('amcs')!, act = useAction(e, r, (x) => x.redirect && router.push(x.redirect));
  return (
    <Card title={<><Link className="hover:underline" href={`/e/amcs/${r._id}`}>{r.title}</Link></>} action={<span className="flex items-center gap-2"><Badge tone={r.risk === 'High' ? 'bad' : r.risk === 'Medium' ? 'warn' : 'good'}>{`${r.risk} risk`}</Badge>{!r.renewedBy && ['Active', 'Expired'].includes(r.status) && app.is('bd', 'amc', 'director') && <Button size="sm" kind="primary" onClick={() => act.start(e.actions.find((a) => a.key === 'renew')!)}>Create renewal proposal</Button>}</span>}>
      {act.dialog}
      <p className="text-ink-2">{r.client} · <span className="ref">{r.no}</span> · <span className={cx(r.daysLeft < 30 && 'font-semibold text-bad')}>{r.daysLeft < 0 ? `Expired ${fmtDate(r.endDate)}` : `Ends ${fmtDate(r.endDate)}, ${r.daysLeft} days left`}</span></p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4 lg:grid-cols-8">{([['Price', fmtMoney(r.price)], ['PM visits done', r.pmDue ? `${r.pmDone} of ${r.pmDue}` : 'None due'], ['Complaints', fmtNum(r.tickets)], ['Within SLA', r.tickets ? `${fmtNum(r.sla)}%` : '–'], ['Repeat / reopened', `${r.repeat} / ${r.reopened}`], ['Client rating', r.rating ? `${fmtNum(r.rating)} / 5` : 'None'], ['Downtime', `${fmtNum(r.downtime)} h`], ['Overdue', fmtMoney(r.overdue)]] as [string, string][]).map(([k, v]) => <div key={k}><dt className="text-[13px] text-ink-2">{k}</dt><dd className="num font-semibold">{v}</dd></div>)}</dl>
      {r.exclusions && <p className="mt-3 text-ink-2">Exclusions: {r.exclusions}</p>}
    </Card>
  );
}
