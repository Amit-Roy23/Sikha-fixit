'use client';
import { useParams } from 'next/navigation';
import { NoAccess, useEntity } from '@/components/entity-guard';
import { RecordList } from '@/components/record-list';

export default function Page() { const { entity } = useParams<{ entity: string }>(), e = useEntity(entity, 'view'); return e ? <RecordList key={entity} e={e} /> : <NoAccess />; }
