'use client';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { Only } from '@/components/admin-only';
import { Badge, Button, Empty, ErrorNote, PageHead, Pager, Skeleton, Td, Th } from '@/components/ui';
import { ENTITY_LIST, getEntity } from '@/config';
import { roleLabel } from '@/config/roles';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

const show = (v: any): string => (v === null || v === undefined || v === '' ? 'empty' : typeof v === 'object' ? JSON.stringify(v).slice(0, 200) : String(v).slice(0, 200));
export default function Page() { return <Only roles={['director']}><Audit /></Only>; }
function Audit() {
  const [q, setQ] = useState(''), [entity, setEntity] = useState(''), [page, setPage] = useState(1), [open, setOpen] = useState(''), { data: d, error, reload } = useApi(`data/audit${qs({ q, entity, page })}`);
  return (
    <>
      <PageHead title="Audit log" sub="Every change, approval, export and sign-in. Entries cannot be edited." />
      <section className="card"><div className="flex flex-wrap gap-2 p-3"><input type="search" className="input max-w-sm" placeholder="Search number, person or action" aria-label="Search audit log" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /><select className="input !w-auto" aria-label="Record type" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(1); }}><option value="">All records</option>{ENTITY_LIST.map((e) => <option key={e.key} value={e.key}>{e.plural}</option>)}</select></div>
        {error ? <div className="p-3"><ErrorNote error={error} retry={reload} /></div> : !d ? <Skeleton /> : !d.rows.length ? <Empty title="No entries found" /> : <><div className="scroll-x border-t"><table className="w-full"><thead><tr className="border-b"><Th>Time</Th><Th>User</Th><Th>Action</Th><Th>Record</Th><Th>Details</Th><Th /></tr></thead><tbody>{d.rows.map((r: Doc) => { const e = getEntity(r.entity); return <Fragment key={r._id}><tr className="border-b"><Td className="num whitespace-nowrap">{fmtDateTime(r.at)}</Td><Td>{r.byName}<span className="block text-[13px] text-ink-2">{r.by === 'system' ? 'Automatic' : roleLabel(r.role)}</span></Td><Td><Badge tone="mute">{e?.actions.find((a) => a.key === r.action)?.label ?? r.action.replace(/([A-Z])/g, ' $1').replace(/^./, (x: string) => x.toUpperCase())}</Badge></Td><Td>{e && r.docId ? <Link className="link ref" href={`/e/${r.entity}/${r.docId}`}>{r.no ?? e.label}</Link> : r.entity}{e && <span className="block text-[13px] text-ink-2">{e.label}</span>}</Td><Td className="max-w-md">{r.summary}</Td><Td>{r.changes?.length > 0 && <Button size="sm" kind="ghost" aria-expanded={open === r._id} onClick={() => setOpen(open === r._id ? '' : r._id)}>{r.changes.length} {r.changes.length === 1 ? 'change' : 'changes'}</Button>}</Td></tr>{open === r._id && <tr className="border-b bg-sunken"><td colSpan={6} className="px-4 py-3"><ul className="space-y-1">{r.changes.map((c: Doc, i: number) => <li key={i}><b>{e?.fields.find((f) => f.key === (c.field ?? c.key))?.label ?? c.label ?? c.field}</b>: <span className="text-ink-2">{show(c.from ?? c.old)}</span> → {show(c.to ?? c.new)}</li>)}</ul></td></tr>}</Fragment>; })}</tbody></table></div><Pager page={d.page} limit={50} total={d.total} onPage={setPage} /></>}
      </section>
    </>
  );
}
