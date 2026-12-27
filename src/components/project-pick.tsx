'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { FieldInput } from './fields';

/** Project selector kept in the address; opens the first running project when none is chosen. */
export function useProject(auto = true) {
  const sp = useSearchParams(), router = useRouter(), path = usePathname(), id = sp.get('project'), [none, setNone] = useState(false);
  useEffect(() => { if (!id && auto) api('lookup/projects?w.status=Active|Mobilisation|Draft|On Hold').then((r) => { const p = r.rows.find((x: any) => x.status === 'Active') ?? r.rows[0]; if (p) router.replace(`${path}?project=${p._id}`); else setNone(true); }).catch(() => setNone(true)); }, [id, auto, path, router]);
  return { id, finding: !id && auto && !none, pick: <div className="w-64"><FieldInput f={{ key: 'project', label: 'Project', type: 'ref', ref: 'projects', required: auto }} doc={{}} value={id} onChange={(v) => router.replace(v ? `${path}?project=${v}` : path)} /></div> };
}
