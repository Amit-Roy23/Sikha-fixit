'use client';
import { useParams, useSearchParams } from 'next/navigation';
import { NoAccess, useEntity } from '@/components/entity-guard';
import { RecordForm } from '@/components/record-form';

export default function Page() { const { entity } = useParams<{ entity: string }>(), e = useEntity(entity, 'create'), sp = useSearchParams(); return e ? <RecordForm key={entity} e={e} prefill={Object.fromEntries(sp)} /> : <NoAccess />; }
