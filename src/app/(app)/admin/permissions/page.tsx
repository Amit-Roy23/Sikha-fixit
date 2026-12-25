'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Lock } from 'lucide-react';
import { Only } from '@/components/admin-only';
import { useApp } from '@/components/app-context';
import { ErrorNote, PageHead, Skeleton, Th, cx } from '@/components/ui';
import { NAV } from '@/config/nav';
import { ROLES, roleLabel, type Role } from '@/config/roles';
import type { Doc } from '@/config/types';
import { api, useApi } from '@/lib/api';

const VERBS: Record<string, string> = { view: 'View', create: 'Create', edit: 'Edit', act: 'Act', export: 'Export' };
export default function Page() { return <Only><Matrix /></Only>; }
function Matrix() {
  const { toast } = useApp(), sp = useSearchParams(), router = useRouter(), role = (sp.get('role') ?? 'director') as Role, { data: d, error, reload } = useApi('data/permissions'), [busy, setBusy] = useState('');
  const flip = async (entity: string, verb: string, on: boolean) => { setBusy(entity + verb); try { await api('data/permission', { role, entity, verb, on }); reload(); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); } }, groups: string[] = [...new Set<string>((d?.entities ?? []).map((e: Doc) => e.module))];
  return (
    <>
      <PageHead title="Permission matrix" sub="Defaults follow the company role policy. Changes apply at once and are written to the audit log."><select className="input !w-auto" aria-label="Role" value={role} onChange={(e) => router.replace(`/admin/permissions?role=${e.target.value}`)}>{(d?.roles ?? [role]).map((r: string) => <option key={r} value={r}>{roleLabel(r)}</option>)}</select></PageHead>
      <p className="mb-4 max-w-3xl text-ink-2">{ROLES[role]?.desc} “Act” covers status changes and approvals where the role is named as an approver.</p>
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : <div className="card scroll-x"><table className="w-full"><thead className="sticky top-0"><tr className="border-b"><Th>Record</Th>{Object.values(VERBS).map((v) => <th key={v} className="th w-24 px-2 py-2 !text-center">{v}</th>)}</tr></thead>{groups.map((g) => <tbody key={g}><tr className="border-b bg-sunken"><th colSpan={6} className="px-4 py-1.5 text-left font-bold">{NAV.find((n) => n.key === g)?.label ?? (g === 'documents' ? 'Documents' : g)}</th></tr>{d.entities.filter((e: Doc) => e.module === g).map((e: Doc) => <tr key={e.key} className="border-b last:border-0"><th scope="row" className="px-4 py-1.5 text-left font-medium">{e.label}</th>{e.cells[role]?.map((x: Doc) => <td key={x.v} className="px-2 py-1.5 text-center"><label title={x.locked ? 'Fixed by the access policy' : x.on !== x.base ? 'Changed from the default' : undefined} className={cx('inline-flex size-9 items-center justify-center rounded-md', x.on !== x.base && 'bg-warn-soft')}>{x.locked && !x.on ? <Lock size={14} className="text-ink-3" aria-label="Fixed, not allowed" /> : <input type="checkbox" className="size-[18px] accent-[var(--brand)]" aria-label={`${VERBS[x.v]} ${e.label}`} checked={x.on} disabled={x.locked || busy === e.key + x.v} onChange={(k) => flip(e.key, x.v, k.target.checked)} />}</label></td>)}</tr>)}</tbody>)}</table></div>}
      <p className="mt-3 text-[13px] text-ink-2">Highlighted cells differ from the default. Client isolation, auditor read-only access and payroll privacy cannot be lifted here.</p>
    </>
  );
}
