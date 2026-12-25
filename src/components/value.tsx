'use client';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { FileText, MapPin } from 'lucide-react';
import type { Doc, Field } from '@/config/types';
import { getEntity } from '@/config';
import { roleLabel } from '@/config/roles';
import { fmtDate, fmtDateTime, fmtMoney, fmtMonth, fmtNum, sum } from '@/lib/format';
import { useApp } from './app-context';
import { Badge, Table, Td, Th } from './ui';

export type Refs = Record<string, { no: string; label: string; entity: string }>;
export const TAGS = ['priority', 'severity', 'result', 'condition', 'risk', 'scopeStatus'];
export const isNum = (f: Field) => ['money', 'number', 'percent'].includes(f.type);
export const blank = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const label = (f: Field, v: string) => (f.key === 'role' || f.key === 'roles' ? roleLabel(v) : f.key === 'entity' ? getEntity(v)?.label ?? v : v);

/** Plain text for a value, used where links make no sense. */
export function textOf(f: Field, v: any, refs: Refs = {}): string {
  if (blank(v)) return '–';
  switch (f.type) {
    case 'money': return fmtMoney(v); case 'number': return fmtNum(v); case 'percent': return `${fmtNum(v)}%`;
    case 'date': return fmtDate(v); case 'datetime': return fmtDateTime(v); case 'month': return fmtMonth(v); case 'bool': return v ? 'Yes' : 'No';
    case 'ref': case 'line': return refs[v]?.label ?? '–'; case 'refs': return v.map((x: string) => refs[x]?.label ?? '–').join(', ');
    case 'multi': return v.map((x: string) => label(f, x)).join(', '); case 'files': return `${v.length} file(s)`;
    default: return label(f, String(v));
  }
}
export function RefLink({ id, refs, plain }: { id: string; refs: Refs; plain?: boolean }) {
  const { can } = useApp(), r = refs[id];
  if (!r) return <span className="text-ink-3">–</span>;
  if (plain || !r.entity || r.entity === 'users' || !can(r.entity, 'view')) return <span>{r.label}</span>;
  return <Link className="link" href={`/e/${r.entity}/${id}`} title={r.no}>{r.label}</Link>;
}
export function FieldValue({ f, v, refs = {}, compact }: { f: Field; v: any; refs?: Refs; compact?: boolean }): ReactNode {
  if (f.type === 'bool') return v ? 'Yes' : 'No';
  if (blank(v)) return <span className="text-ink-3">–</span>;
  if (f.type === 'ref') return <RefLink id={v} refs={refs} plain={compact} />;
  if (f.type === 'refs') return <span>{v.map((x: string, i: number) => <Fragment key={x}>{i > 0 && ', '}<RefLink id={x} refs={refs} plain={compact} /></Fragment>)}</span>;
  if (f.type === 'phone' && !compact) return <a className="link" href={`tel:${v}`}>{v}</a>;
  if (f.type === 'email' && !compact) return <a className="link break-all" href={`mailto:${v}`}>{v}</a>;
  if (f.type === 'files') return compact ? `${v.length} file(s)` : <Files files={v} />;
  if (f.type === 'table') return <RowsTable f={f} rows={v} refs={refs} />;
  if (f.type === 'select' && TAGS.includes(f.key)) return <Badge tone={v === 'Low' ? 'mute' : undefined}>{v}</Badge>;
  if (/geo$/i.test(f.key) && !compact) return <a className="link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${encodeURIComponent(v)}`}>{v}</a>;
  if (isNum(f)) return <span className="num">{textOf(f, v)}</span>;
  return <span className={compact ? '' : 'break-words whitespace-pre-wrap'}>{textOf(f, v, refs)}</span>;
}
export function RowsTable({ f, rows, refs }: { f: Field; rows: Doc[]; refs: Refs }) {
  const cols = (f.columns ?? []).filter((x) => rows.some((r) => !blank(r[x.key]) && r[x.key] !== false)), tot = cols.filter((x) => x.type === 'money' && /amount|net|gross|total/i.test(x.key));
  return (
    <div className="rounded-lg border">
      <Table head={<><Th>#</Th>{cols.map((x) => <Th key={x.key} r={isNum(x)}>{x.label}</Th>)}</>}>
        {rows.map((r, i) => <tr key={r.id ?? i} className="border-b last:border-0"><Td className="num text-ink-3">{i + 1}</Td>{cols.map((x) => <Td key={x.key} r={isNum(x)} className={isNum(x) ? '' : 'min-w-28 max-w-md'}><FieldValue f={x} v={r[x.key]} refs={refs} /></Td>)}</tr>)}
        {tot.length > 0 && rows.length > 1 && <tr className="border-t bg-sunken font-bold"><Td />{cols.map((x, i) => <Td key={x.key} r={isNum(x)}>{tot.includes(x) ? fmtMoney(sum(rows, (r) => r[x.key])) : i === 0 ? 'Total' : ''}</Td>)}</tr>}
      </Table>
    </div>
  );
}
export function Files({ files }: { files: Doc[] }) {
  return (
    <ul className="flex flex-wrap gap-2.5">
      {files.map((x) => {
        const img = /^image\/(jpeg|png|webp|gif)/.test(x.type), local = String(x.id).startsWith('local:');
        return (
          <li key={x.id} className="w-36">
            <a href={local ? undefined : `/api/files/${x.id}`} target="_blank" rel="noreferrer" className="block rounded-lg border p-1.5 hover:border-line-strong">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {img && !local ? <img src={`/api/files/${x.id}`} alt={x.name} loading="lazy" className="h-24 w-full rounded object-cover" /> : <span className="flex h-24 items-center justify-center rounded bg-sunken text-ink-3"><FileText size={26} strokeWidth={1.5} /></span>}
              <span className="mt-1 block truncate text-[12.5px] font-medium">{x.name}</span>
              {x.takenAt && <span className="block text-[12px] text-ink-2">{fmtDateTime(x.takenAt)}</span>}
            </a>
            {x.geo && <a className="link mt-0.5 inline-flex items-center gap-1 text-[12px]" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${encodeURIComponent(x.geo)}`}><MapPin size={12} />Location</a>}
          </li>
        );
      })}
    </ul>
  );
}
