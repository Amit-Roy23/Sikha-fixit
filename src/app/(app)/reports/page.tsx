'use client';
import Link from 'next/link';
import { Card, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';

export default function Reports() {
  const { data: d, error, reload } = useApi('reports/catalogue'), rows: Doc[] = d?.rows ?? [], groups = [...new Set(rows.map((r) => r.group))];
  return <><PageHead title="Reports" sub="Choose a report, set its filters, then view, print or export it." />{error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : <div className="grid items-start gap-4 lg:grid-cols-2">{groups.map((g) => <Card key={g} title={g} pad={false}><ul className="mt-1 border-t">{rows.filter((r) => r.group === g).map((r) => <li key={r.key} className="border-b last:border-0"><Link href={`/reports/${r.key}`} className="block px-4 py-3 hover:bg-brand-soft/60"><span className="block font-semibold">{r.label}</span><span className="text-ink-2">{r.desc}</span></Link></li>)}</ul></Card>)}</div>}</>;
}
