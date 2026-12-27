'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Check, ChevronLeft, EllipsisVertical, Pencil, Plus, Printer, Undo2, X } from 'lucide-react';
import type { Action, Doc, Entity, Field } from '@/config/types';
import { roleLabel } from '@/config/roles';
import { useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtNum } from '@/lib/format';
import { useQueue } from '@/lib/offline';
import { useAction } from './actions';
import { useApp } from './app-context';
import { ContactButtons, Conversation } from './conversation';
import { seedRefs } from './fields';
import { isLate } from './record-list';
import { groupSections } from './record-form';
import { Comparison, Scenarios } from './screens/compare';
import { Badge, Button, Card, Empty, ErrorNote, Menu, Skeleton, Tabs, cx, menuItem } from './ui';
import { FieldValue, blank } from './value';

/** Applies work that is still waiting on this device, so field staff can keep going offline. */
function overlay(e: Entity, d: { doc: Doc; actions: Action[] }, queue: ReturnType<typeof useQueue>, role: string) {
  const mine = queue.filter((q) => q.doc?.id === d.doc._id && !q.error); if (!mine.length) return { ...d, waiting: 0 };
  let doc = { ...d.doc }; for (const q of mine) { const a = e.actions.find((x) => x.key === q.doc!.action); doc = { ...doc, ...(a?.transient ? {} : q.body.input), status: a?.to ?? doc.status }; }
  return { ...d, doc, waiting: mine.length, actions: e.actions.filter((a) => a.offline && (a.from === '*' || a.from.includes(doc.status)) && (!a.roles || role === 'super_admin' || a.roles.includes(role as any))) };
}
const EXTRA: Record<string, { key: string; label: string }> = { rfqs: { key: 'compare', label: 'Comparative statement' }, boqs: { key: 'scenarios', label: 'Compare scenarios' } };

export function RecordDetail({ e, id }: { e: Entity; id: string }) {
  const app = useApp(), router = useRouter(), queue = useQueue(), [tab, setTab] = useState('overview'), [tick, setTick] = useState(0);
  const { data: raw, error, reload } = useApi(`e/${e.key}/${id}`), { data: rel, reload: reloadRel } = useApi(app.me.role === 'client' && e.key !== 'properties' ? null : `e/${e.key}/${id}/related`);
  const data = raw ? overlay(e, raw, queue, app.me.role) : null, doc = data?.doc, refs = raw?.refs ?? {}; seedRefs(refs);
  const act = useAction(e, doc, (r) => { if (r.redirect) router.push(r.redirect); else { reload(); reloadRel(); setTick((t) => t + 1); } });
  if (error && !doc) return <div className="mx-auto max-w-xl py-10"><ErrorNote error={error} retry={reload} /><p className="mt-4"><Link className="link" href={`/e/${e.key}`}>Back to {e.plural}</Link></p></div>;
  if (!doc || !data) return <div className="card"><Skeleton rows={10} /></div>;
  const fields = app.fields(e), tf = fields.find((f) => f.key === e.title), main = data.actions.filter((a) => a.tone === 'primary'), rest = data.actions.filter((a) => a.tone !== 'primary'), links = (rel?.groups ?? []).filter((g: Doc) => g.count), linkCount = links.reduce((n: number, g: Doc) => n + g.count, 0), x = EXTRA[e.key], showX = x && (e.key !== 'rfqs' || app.can('vendorQuotes', 'view'));
  const facts = e.list.filter((k) => k !== e.title).map((k) => fields.find((f) => f.key === k)).filter((f): f is Field => !!f && f.type !== 'table' && !blank(doc[f.key])).slice(0, 5);
  const tabs = [{ key: 'overview', label: 'Overview' }, ...(showX ? [x] : []), ...(rel ? [{ key: 'linked', label: 'Linked records', count: linkCount }] : []), ...(e.comms && app.can('communications', 'view') ? [{ key: 'talk', label: 'Conversations' }] : []), { key: 'history', label: 'History', count: doc.history?.length ?? 0 }];
  const big = fields.filter((f) => f.type === 'table' && !blank(doc[f.key]));
  return (
    <>
      <Link href={`/e/${e.key}`} className="mb-2 inline-flex items-center gap-1 font-medium text-ink-2 hover:text-brand"><ChevronLeft size={16} />{e.plural}</Link>
      <header className="card mb-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4 sm:px-5">
          <div className="min-w-0 max-w-3xl">
            <h1 className="text-[24px] leading-tight font-bold tracking-[-.01em] break-words">{tf?.type === 'date' && `${e.label}, `}{tf ? <FieldValue f={tf} v={doc[e.title]} refs={refs} compact /> : doc.no}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-ink-2"><span className="ref text-ink">{doc.no}</span>{doc.rev > 0 && <span>Revision {doc.rev}</span>}<Badge>{doc.status}</Badge>{fields.filter((f) => isLate(f.key, doc[f.key], doc.status)).slice(0, 1).map((f) => <Badge key={f.key} tone="bad">{`${f.label} passed`}</Badge>)}{data.waiting > 0 && <Badge tone="warn">Waiting to send</Badge>}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {main.slice(0, 2).map((a, i) => <Button key={a.key} kind={i === 0 ? 'primary' : undefined} busy={act.busy === a.key} disabled={!!act.busy} onClick={() => act.start(a)}>{a.label}</Button>)}
            <ContactButtons e={e} doc={doc} onLogged={() => { setTick((t) => t + 1); setTab('talk'); }} />
            {raw.canEdit && !data.waiting && <Link className="btn" href={`/e/${e.key}/${id}/edit`}><Pencil size={15} />Edit</Link>}
            {(rest.length > 0 || main.length > 2 || e.print) && <Menu label="More actions" btn="btn btn-icon" button={<EllipsisVertical size={18} />}><ul>{[...main.slice(2), ...rest].map((a) => <li key={a.key}><button type="button" className={cx(menuItem, a.tone === 'danger' && 'text-bad')} onClick={() => act.start(a)}>{a.label}</button></li>)}{e.print && <li><a className={menuItem} href={`/print/${e.key}/${id}`} target="_blank" rel="noreferrer"><Printer size={16} />Print / PDF</a></li>}</ul></Menu>}
          </div>
        </div>
        {facts.length > 0 && <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t px-4 py-3.5 sm:grid-cols-3 sm:px-5 lg:flex lg:flex-wrap lg:gap-x-12">{facts.map((f) => <div key={f.key} className="min-w-0"><dt className="text-[13px] text-ink-2">{f.label}</dt><dd className={cx('mt-0.5 max-w-72 truncate font-bold', isLate(f.key, doc[f.key], doc.status) && 'text-bad')}><FieldValue f={f} v={doc[f.key]} refs={refs} /></dd></div>)}</dl>}
      </header>
      {act.dialog}
      {doc.approval && <Approval doc={doc} />}
      {e.key === 'projects' && <nav aria-label="Project views" className="mb-4 flex flex-wrap gap-2">{([['tasks', '/projects/board', 'Task board'], ['tasks', '/projects/gantt', 'Gantt'], ['raBills', '/finance/cost-sheet', 'Cost sheet']] as const).filter(([k]) => app.can(k, 'view') && (k !== 'raBills' || app.is('director', 'accounts', 'pm', 'auditor'))).map(([, h, l]) => <Link key={h} className="btn btn-sm" href={`${h}?project=${id}`}>{l}</Link>)}</nav>}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'overview' && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-4">
            {groupSections(fields.filter((f) => f.type !== 'table' && f.type !== 'password')).map(([name, fs]) => { const show = fs.filter((f) => !blank(doc[f.key]) || (!f.readOnly && f.type !== 'files')); if (!show.some((f) => !blank(doc[f.key]) && (f.type !== 'bool' || doc[f.key]))) return null; return <Card key={name} title={name || 'Details'}><dl className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2 lg:grid-cols-3">{show.map((f) => <div key={f.key} className={cx('min-w-0', ['textarea', 'files', 'refs'].includes(f.type) && 'sm:col-span-2 lg:col-span-3')}><dt className="text-[13px] text-ink-2">{f.label}</dt><dd className={cx('mt-0.5 font-medium', isLate(f.key, doc[f.key], doc.status) && 'text-bad')}><FieldValue f={f} v={doc[f.key]} refs={refs} /></dd></div>)}</dl></Card>; })}
            {big.map((f) => <Card key={f.key} title={`${f.label} (${fmtNum(doc[f.key].length)})`}><FieldValue f={f} v={doc[f.key]} refs={refs} /></Card>)}
          </div>
          <Card title="Record" className="xl:sticky xl:top-20"><dl className="space-y-2.5">{doc.createdByName && <KV k="Created by" v={doc.createdByName} />}<KV k="Created" v={fmtDateTime(doc.createdAt)} />{doc.updatedByName && <KV k="Updated by" v={doc.updatedByName} />}<KV k="Updated" v={fmtDateTime(doc.updatedAt)} />{doc.revisionOf && <KV k="Revision of" v={<Link className="link" href={`/e/${e.key}/${doc.revisionOf}`}>Previous version</Link>} />}{doc.supersededBy && <KV k="Replaced by" v={<Link className="link" href={`/e/${e.key}/${doc.supersededBy}`}>Newer version</Link>} />}</dl></Card>
        </div>
      )}
      {tab === 'compare' && <Comparison rfq={id} onAward={data.actions.some((a) => a.key === 'award') ? (vendor) => act.start(data.actions.find((a) => a.key === 'award')!, { vendor }) : undefined} />}
      {tab === 'scenarios' && <Scenarios boq={id} />}
      {tab === 'linked' && <Linked groups={rel?.groups ?? []} id={id} />}
      {tab === 'talk' && <div className="card p-4"><Conversation e={e} id={id} tick={tick} /></div>}
      {tab === 'history' && <div className="card p-4"><ol className="space-y-0">{[...(doc.history ?? [])].reverse().map((h: Doc, i: number) => <li key={i} className="relative border-l pb-5 pl-5 last:pb-0"><i className="absolute top-1.5 -left-[5px] size-[9px] rounded-full bg-brand" /><p className="font-semibold">{h.action}{h.from !== h.to && h.to && <span className="ml-2 font-normal text-ink-2">{h.from ? `${h.from} → ` : ''}{h.to}</span>}</p><p className="text-[13px] text-ink-2">{h.byName}{h.role ? `, ${roleLabel(h.role)}` : ''} · {fmtDateTime(h.at)}</p>{h.remarks && <p className="mt-1 max-w-2xl whitespace-pre-wrap">{h.remarks}</p>}</li>)}</ol></div>}
    </>
  );
}
const KV = ({ k, v }: { k: string; v: React.ReactNode }) => <div className="flex justify-between gap-4"><dt className="text-ink-2">{k}</dt><dd className="text-right font-medium">{v}</dd></div>;

function Approval({ doc }: { doc: Doc }) {
  const { steps, idx } = doc.approval;
  return (
    <ol className="card mb-4 flex flex-col gap-3 p-4 md:flex-row md:gap-6" aria-label="Approval steps">
      {steps.map((s: Doc, i: number) => { const now = i === idx && doc.status === 'Submitted', Icon = s.decision === 'Approved' ? Check : s.decision === 'Returned' ? Undo2 : X; return (
        <li key={i} className="flex min-w-0 flex-1 gap-3"><span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold', s.decision === 'Approved' ? 'bg-good-soft text-good' : s.decision ? 'bg-bad-soft text-bad' : now ? 'bg-brand text-brand-ink' : 'bg-mute-soft text-ink-2')}>{s.decision ? <Icon size={15} /> : i + 1}</span>
          <div className="min-w-0"><p className="font-semibold">{s.label}</p><p className="text-[13px] text-ink-2">{s.decision ? `${s.decision} by ${s.byName}, ${fmtDateTime(s.at)}` : now ? `Waiting for ${s.roles.map(roleLabel).join(' or ')}` : s.roles.map(roleLabel).join(' or ')}</p>{s.remarks && <p className="mt-0.5 text-[13px]">“{s.remarks}”</p>}</div></li>); })}
    </ol>
  );
}
function Linked({ groups, id }: { groups: Doc[]; id: string }) {
  if (!groups.length) return <div className="card"><Empty title="No linked records" /></div>;
  const link = (g: Doc) => `/e/${g.entity}/new?${g.field}=${id}`, full = groups.filter((g) => g.count), none = groups.filter((g) => !g.count && g.canCreate);
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {full.map((g) => <Card key={g.entity + g.field} pad={false} title={<>{g.label} <span className="num font-medium text-ink-3">{g.count}</span></>} action={g.canCreate && <Link className="btn btn-ghost btn-sm" href={link(g)}><Plus size={15} />Add</Link>}><ul className="mt-1 border-t">{g.rows.map((r: Doc) => <li key={r._id} className="border-b last:border-0"><Link href={`/e/${g.entity}/${r._id}`} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 hover:bg-brand-soft/60"><span className="min-w-0"><span className="block truncate font-medium">{r.title}</span><span className="ref text-[13px] text-ink-2">{r.no}</span><span className="text-[13px] text-ink-2"> · {fmtDate(r.date)}</span></span><Badge>{r.status}</Badge></Link></li>)}</ul>{g.count > g.rows.length && <p className="border-t px-4 py-2.5"><Link className="link" href={`/e/${g.entity}?f.${g.field}=${id}`}>See all {g.count}</Link></p>}</Card>)}
      </div>
      {none.length > 0 && <Card title="Add to this record"><div className="flex flex-wrap gap-2">{none.map((g) => <Link key={g.entity + g.field} className="btn btn-sm" href={link(g)}><Plus size={15} />{g.label}</Link>)}</div></Card>}
    </div>
  );
}
