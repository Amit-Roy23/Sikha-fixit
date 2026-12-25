'use client';
import Link from 'next/link';
import { useProject } from '@/components/project-pick';
import { Badge, Card, Empty, ErrorNote, Meter, PageHead, Skeleton, Table, Td, Th, cx } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtMoney, fmtNum, fmtShort } from '@/lib/format';

export default function CostSheet() {
  const { id, pick } = useProject(false), { data: d, error, reload } = useApi(`data/costSheet${id ? `?project=${id}` : ''}`), p: Doc | undefined = id ? d?.rows[0] : undefined;
  return (
    <>
      <PageHead title="Project cost sheet" sub="Budget against posted cost and open commitments, with revenue and collection.">{pick}</PageHead>
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : !d.rows.length ? <div className="card"><Empty title="No projects yet" /></div> : p ? (
        <div className="space-y-4">
          <dl className="card grid grid-cols-2 gap-px overflow-hidden bg-line md:grid-cols-4">{([['Contract value', p.contractValue], ['Revenue billed', p.revenue], ['Cost to date', p.cost], ['Margin to date', p.margin], ['Budget', p.budget], ['Open commitments', p.committed], ['Received', p.received], ['Receivable', p.receivable], ['Work done value', p.earned], ['Verified value', p.certified], ['Verified, not billed', p.unbilled], ['Retention held by client', p.retention]] as [string, number][]).map(([k, v]) => <div key={k} className="bg-surface px-4 py-3"><dt className="text-ink-2">{k}</dt><dd title={fmtMoney(v)} className={cx('num text-[19px] font-bold', v < 0 && 'text-bad')}>{fmtShort(v)}</dd></div>)}</dl>
          <Card title={<Link className="hover:underline" href={`/e/projects/${p._id}`}>{p.name}</Link>} action={<Badge>{p.status}</Badge>} pad={false}><Table head={<><Th>Cost head</Th><Th r>Budget</Th><Th r>Actual</Th><Th r>Committed</Th><Th r>Left</Th><Th>Used</Th></>}>{p.heads.map((h: Doc) => { const u = h.budget ? ((h.actual + h.committed) / h.budget) * 100 : h.actual + h.committed ? 100 : 0; return <tr key={h.head} className="border-t"><Td className="font-semibold">{h.head}</Td><Td r>{fmtMoney(h.budget)}</Td><Td r>{fmtMoney(h.actual)}</Td><Td r>{fmtMoney(h.committed)}</Td><Td r className={h.variance < 0 ? 'font-semibold text-bad' : ''}>{fmtMoney(h.variance)}</Td><Td className="min-w-36"><span className="num text-[13px]">{h.budget ? `${fmtNum(Math.round(u))}%` : 'No budget'}</span><Meter value={u} tone={u > 100 || !h.budget ? 'var(--st-critical)' : 'var(--s1)'} /></Td></tr>; })}</Table></Card>
        </div>
      ) : <Card pad={false}><Table head={<><Th>Project</Th><Th r>Contract</Th><Th r>Budget</Th><Th r>Cost</Th><Th r>Committed</Th><Th r>Revenue</Th><Th r>Margin</Th><Th r>Receivable</Th></>}>{d.rows.map((r: Doc) => <tr key={r._id} className="border-b last:border-0"><Td><Link className="link" href={`/finance/cost-sheet?project=${r._id}`}>{r.name}</Link><span className="ref block text-[13px] text-ink-2">{r.no}</span></Td>{['contractValue', 'budget', 'cost', 'committed', 'revenue'].map((k) => <Td key={k} r>{fmtMoney(r[k])}</Td>)}<Td r className={r.margin < 0 ? 'text-bad' : ''}>{fmtMoney(r.margin)}<span className="block text-[13px] text-ink-2">{fmtNum(r.marginPct)}%</span></Td><Td r>{fmtMoney(r.receivable)}</Td></tr>)}</Table></Card>}
    </>
  );
}
