'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Check, Undo2, X } from 'lucide-react';
import { useAction } from '@/components/actions';
import { Button, Card, Empty, ErrorNote, PageHead, Skeleton, Spinner } from '@/components/ui';
import { getEntity } from '@/config';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtDateTime, fmtMoney } from '@/lib/format';

export default function Approvals() {
  const { data: d, error, reload } = useApi('data/approvals'), [type, setType] = useState('');
  const rows: Doc[] = d?.rows ?? [], types = [...new Map(rows.map((r) => [r.entity, r.label])).entries()], list = rows.filter((r) => !type || r.entity === type);
  return (
    <>
      <PageHead title="Approvals" sub="Records waiting for your decision, oldest first.">{types.length > 1 && <select className="input !w-auto" aria-label="Record type" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types ({rows.length})</option>{types.map(([k, l]) => <option key={k} value={k}>{l} ({rows.filter((r) => r.entity === k).length})</option>)}</select>}</PageHead>
      {error ? <ErrorNote error={error} retry={reload} /> : <Card pad={false}>{!d ? <Skeleton /> : !list.length ? <Empty title="No approvals waiting">You will get an alert when a record needs your decision.</Empty> : <ul>{list.map((r) => <Row key={r._id} r={r} reload={reload} />)}</ul>}</Card>}
    </>
  );
}
function Row({ r, reload }: { r: Doc; reload: () => void }) {
  const e = getEntity(r.entity)!, act = useAction(e, r, reload), run = (k: string) => act.start(e.actions.find((a) => a.kind === k)!);
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b px-4 py-3.5 last:border-0">
      <div className="min-w-56 flex-1"><Link className="link" href={`/e/${r.entity}/${r._id}`}>{r.title}</Link><p className="text-[13px] text-ink-2">{r.label} · <span className="ref">{r.no}</span> · {r.step}{r.steps > 1 && ` (step ${r.stepNo} of ${r.steps})`}</p><p className="text-[13px] text-ink-2">Sent by {r.by}, {fmtDateTime(r.submittedAt)}</p></div>
      {r.amount !== null && <span className="num text-base font-bold">{fmtMoney(r.amount)}</span>}
      <span className="flex gap-2">{act.busy && <Spinner />}<Button size="sm" kind="primary" onClick={() => run('approve')}><Check size={16} />Approve</Button><Button size="sm" onClick={() => run('return')}><Undo2 size={15} />Return</Button><Button size="sm" kind="danger" onClick={() => run('reject')}><X size={15} />Reject</Button></span>
      {act.dialog}
    </li>
  );
}
