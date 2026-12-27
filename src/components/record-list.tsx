'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, ListFilter, Plus, Search, X } from 'lucide-react';
import type { Doc, Entity, Field } from '@/config/types';
import { fieldOf } from '@/config';
import { qs, useApi } from '@/lib/api';
import { today } from '@/lib/format';
import { useApp } from './app-context';
import { FieldInput, seedRefs } from './fields';
import { Badge, Button, Empty, ErrorNote, Menu, PageHead, Pager, Skeleton, cx } from './ui';
import { FieldValue, isNum, type Refs } from './value';

const LIMIT = 20, CLOSED = ['Closed', 'Paid', 'Completed', 'Cancelled', 'Won', 'Lost', 'Done', 'Posted', 'Approved', 'Rejected', 'Reversed', 'Awarded', 'Verified', 'Renewed', 'Expired', 'Superseded', 'Inactive', 'Left', 'Resolved', 'Awaiting Client', 'Issued', 'Accepted', 'Received', 'Sent'];
const DUE = ['dueDate', 'followUpDate', 'slaDue', 'resolutionDue', 'plannedFinish', 'requiredBy', 'deadline', 'scheduledDate', 'validTo'];
export const isLate = (key: string, v: any, status: string) => DUE.includes(key) && !!v && !CLOSED.includes(status) && (String(v).length > 10 ? Date.parse(v) < Date.now() : v < today());

export function RecordList({ e, title, sub, fixed = {} }: { e: Entity; title?: string; sub?: string; fixed?: Doc }) {
  const app = useApp(), router = useRouter(), path = usePathname(), sp = useSearchParams(), fields = app.fields(e);
  const q = Object.fromEntries(sp), page = Number(q.page) || 1, [text, setText] = useState(q.q ?? '');
  const go = (set: Doc, keep = false) => router.replace(`${path}${qs({ ...q, ...(keep ? {} : { page: undefined }), ...set })}`, { scroll: false });
  const typed = useRef(text);
  useEffect(() => { if (typed.current !== (q.q ?? '')) { typed.current = q.q ?? ''; setText(q.q ?? ''); } }, [q.q]); // a menu link or the Clear button changed the address
  const search = useRef<ReturnType<typeof setTimeout>>(undefined), latest = useRef(go); latest.current = go;
  const type = (t: string) => { setText(t); clearTimeout(search.current); search.current = setTimeout(() => { typed.current = t; latest.current({ q: t }); }, 300); };
  const { data, error, loading, reload } = useApi(`e/${e.key}${qs({ ...q, ...fixed, limit: LIMIT })}`);
  const refs: Refs = data?.refs ?? {}; seedRefs(refs);
  const cols = e.list.map((k) => fields.find((f) => f.key === k)).filter((f): f is Field => !!f), filters = fields.filter((f) => f.filter && f.type !== 'table' && f.key !== 'client' || (f.filter && f.key === 'client' && app.me.role !== 'client'));
  const chosen = (q.status ?? '').split(',').filter(Boolean), active = filters.filter((f) => q[`f.${f.key}`]), hasFilter = !!(q.q || q.status || q.from || q.to || active.length), sort = q.sort ?? 'createdAt', dir = q.dir ?? 'desc';
  const steps = e.statuses.filter((s) => data?.byStatus?.[s] || chosen.includes(s)), all = Object.values((data?.byStatus ?? {}) as Record<string, number>).reduce((a, b) => a + b, 0);
  const df = e.dateField ? fieldOf(e, e.dateField)?.label ?? 'Date' : 'Created';
  const sorter = (key: string, label: string, r?: boolean) => <button type="button" className={cx('inline-flex items-center gap-1 hover:text-ink', r && 'flex-row-reverse')} onClick={() => go({ sort: key, dir: sort === key && dir === 'asc' ? 'desc' : 'asc' })}>{label}{sort === key && (dir === 'asc' ? <ArrowUp size={13} aria-label="ascending" /> : <ArrowDown size={13} aria-label="descending" />)}</button>;
  const cell = (f: Field, r: Doc) => <span className={isLate(f.key, r[f.key], r.status) ? 'font-semibold text-bad' : ''}><FieldValue f={f} v={r[f.key]} refs={refs} compact /></span>;
  return (
    <>
      <PageHead title={title ?? e.plural} sub={sub ?? e.help}>
        {app.can(e.key, 'export') && <a className="btn" href={`/api/e/${e.key}/export${qs({ ...q, ...fixed, page: undefined })}`}><Download size={16} />Export</a>}
        {app.can(e.key, 'create') && <Link className="btn btn-primary" href={`/e/${e.key}/new${qs(Object.fromEntries(Object.entries(q).filter(([k]) => k.startsWith('f.')).map(([k, v]) => [k.slice(2), v])))}`}><Plus size={17} />New {e.label.toLowerCase()}</Link>}
      </PageHead>
      <section className="card overflow-clip">
        {steps.length > 1 && <div role="group" aria-label="Status" className="flex flex-wrap gap-2 border-b px-3 py-3"><button type="button" className="chip" aria-pressed={!chosen.length} onClick={() => go({ status: undefined })}>All<span className="num opacity-80">{all}</span></button>{steps.map((s) => <button key={s} type="button" className="chip" aria-pressed={chosen.includes(s)} onClick={() => go({ status: (chosen.includes(s) ? chosen.filter((y) => y !== s) : [...chosen, s]).join(',') || undefined })}>{s}<span className="num opacity-80">{data?.byStatus?.[s] ?? 0}</span></button>)}</div>}
        <div className="flex flex-wrap items-center gap-2 p-3">
          <label className="relative min-w-52 flex-1 sm:max-w-sm"><Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" /><input type="search" className="input pl-9" placeholder={`Search ${e.plural.toLowerCase()}`} aria-label={`Search ${e.plural}`} value={text} onChange={(x) => type(x.target.value)} /></label>
          <Menu align="left" className="w-80 !overflow-visible p-4" button={<><ListFilter size={16} />Filters{active.length + (q.from || q.to ? 1 : 0) > 0 && <span className="num text-brand">{active.length + (q.from || q.to ? 1 : 0)}</span>}</>}>{() => (
            <div className="space-y-3">
              {filters.map((f) => <div key={f.key}><span className="mb-1 block text-[13px] font-semibold">{f.label}</span>{f.type === 'bool' ? <select className="input" aria-label={f.label} value={q[`f.${f.key}`] ?? ''} onChange={(x) => go({ [`f.${f.key}`]: x.target.value })}><option value="">Any</option><option value="true">Yes</option><option value="false">No</option></select> : <FieldInput f={{ ...f, required: false, where: undefined, type: f.type === 'refs' ? 'ref' : f.type === 'multi' ? 'select' : f.type }} value={q[`f.${f.key}`] ?? null} doc={{}} onChange={(v) => go({ [`f.${f.key}`]: v })} />}</div>)}
              <fieldset><legend className="mb-1 text-[13px] font-semibold">{df}</legend><div className="grid grid-cols-2 gap-2"><input type="date" className="input" aria-label={`${df} from`} value={q.from ?? ''} onChange={(x) => go({ from: x.target.value })} /><input type="date" className="input" aria-label={`${df} to`} value={q.to ?? ''} onChange={(x) => go({ to: x.target.value })} /></div></fieldset>
            </div>)}</Menu>
          {hasFilter && <Button kind="ghost" onClick={() => { clearTimeout(search.current); setText(''); router.replace(path, { scroll: false }); }}><X size={16} />Clear</Button>}
        </div>
        {error ? <div className="p-3"><ErrorNote error={error} retry={reload} /></div> : !data ? <Skeleton rows={8} /> : !data.rows.length ? (
          <Empty title={hasFilter ? 'Nothing matches these filters' : `No ${e.plural.toLowerCase()} yet`} action={!hasFilter && app.can(e.key, 'create') ? <Link className="btn btn-primary" href={`/e/${e.key}/new`}><Plus size={17} />New {e.label.toLowerCase()}</Link> : undefined}>{hasFilter ? 'Change or clear the filters to see more records.' : e.noCreate ? e.help ?? 'Records appear here automatically from the linked workflow.' : undefined}</Empty>
        ) : (
          <div className={cx('transition-opacity', loading && 'opacity-60')}>
            <div className="scroll-x hidden md:block">
              <table className="w-full border-collapse">
                <thead><tr className="thead border-y"><th className="th px-4 py-2">{sorter('no', 'No.')}</th>{cols.map((f) => <th key={f.key} className={cx('th px-3 py-2', isNum(f) && '!text-right')}>{f.type === 'refs' ? f.label : sorter(f.key, f.label, isNum(f))}</th>)}<th className="th px-3 py-2">{sorter('status', 'Status')}</th></tr></thead>
                <tbody>{data.rows.map((r: Doc) => <tr key={r._id} className="cursor-pointer border-b last:border-0 hover:bg-brand-soft/60" onClick={(x) => { if (!(x.target as HTMLElement).closest('a') && !getSelection()?.toString()) { if (x.metaKey || x.ctrlKey) open(`/e/${e.key}/${r._id}`); else router.push(`/e/${e.key}/${r._id}`); } }}>
                  <td className="px-4 py-2.5 align-top"><Link className="link ref" href={`/e/${e.key}/${r._id}`}>{r.no}</Link></td>
                  {cols.map((f, i) => <td key={f.key} className={cx('px-3 py-2.5 align-top', isNum(f) ? 'num text-right' : f.type === 'date' ? 'num whitespace-nowrap' : 'max-w-72', i === 0 && 'font-semibold')}>{cell(f, r)}</td>)}
                  <td className="px-3 py-2.5 align-top"><Badge>{r.status}</Badge></td>
                </tr>)}</tbody>
              </table>
            </div>
            <ul className="border-t md:hidden">{data.rows.map((r: Doc) => <li key={r._id} className="border-b last:border-0"><Link href={`/e/${e.key}/${r._id}`} className="block px-4 py-3 active:bg-sunken"><span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block font-semibold">{cols[0] ? <FieldValue f={cols[0]} v={r[cols[0].key]} refs={refs} compact /> : r.no}</span><span className="ref text-[13px] text-ink-2">{r.no}</span></span><Badge>{r.status}</Badge></span><span className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">{cols.slice(1, 5).map((f) => <span key={f.key} className="min-w-0"><span className="block text-[12.5px] text-ink-3">{f.label}</span><span className="block truncate">{cell(f, r)}</span></span>)}</span></Link></li>)}</ul>
            <Pager page={page} limit={LIMIT} total={data.total} onPage={(p) => { go({ page: p }, true); scrollTo({ top: 0 }); }} />
          </div>
        )}
      </section>
    </>
  );
}
