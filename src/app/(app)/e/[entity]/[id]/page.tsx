'use client';
import { useParams } from 'next/navigation';
import { NoAccess, useEntity } from '@/components/entity-guard';
import { RecordDetail } from '@/components/record-detail';

export default function Page() { const { entity, id } = useParams<{ entity: string; id: string }>(), e = useEntity(entity, 'view'); return e ? <RecordDetail key={id} e={e} id={id} /> : <NoAccess />; }
