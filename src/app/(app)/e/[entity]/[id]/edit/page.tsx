'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { NoAccess, useEntity } from '@/components/entity-guard';
import { seedRefs } from '@/components/fields';
import { RecordForm } from '@/components/record-form';
import { ErrorNote, Skeleton } from '@/components/ui';
import { useApi } from '@/lib/api';

export default function Page() {
  const { entity, id } = useParams<{ entity: string; id: string }>(), e = useEntity(entity, 'edit'), { data, error, reload } = useApi(e ? `e/${entity}/${id}` : null);
  if (!e) return <NoAccess />; if (error) return <ErrorNote error={error} retry={reload} />; if (!data) return <div className="card"><Skeleton rows={10} /></div>;
  seedRefs(data.refs);
  if (!data.canEdit) return <div className="card p-6"><p className="font-semibold">{data.doc.no} is {data.doc.status} and can no longer be edited.</p><p className="mt-1 text-ink-2">Approved records are changed through a revision, reversal or cancellation so the original stays on file.</p><Link className="btn mt-4" href={`/e/${entity}/${id}`}>Back to {data.doc.no}</Link></div>;
  return <RecordForm key={id + data.doc.version} e={e} doc={data.doc} />;
}
