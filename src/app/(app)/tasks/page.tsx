'use client';
import { useState } from 'react';
import { TaskRows } from '@/components/task-rows';
import { Card, Empty, ErrorNote, PageHead, Skeleton, Tabs } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { addDays } from '@/lib/format';

export default function Tasks() {
  const { data: d, error, reload } = useApi('data/tasks'), [tab, setTab] = useState('all');
  if (error) return <ErrorNote error={error} retry={reload} />;
  const rows: Doc[] = d?.rows ?? [], t = d?.today ?? '', in7 = t && addDays(t, 7), day = (r: Doc) => r.due?.slice(0, 10), f: Record<string, (r: Doc) => boolean> = { all: () => true, late: (r) => !!r.due && day(r) < t, today: (r) => day(r) === t, week: (r) => !!r.due && day(r) > t && day(r) <= in7 };
  const list = rows.filter(f[tab]);
  return <><PageHead title="My tasks" sub="Everything assigned to you, across projects, service and sales." /><Tabs value={tab} onChange={setTab} tabs={[['all', 'All'], ['late', 'Late'], ['today', 'Today'], ['week', 'Next 7 days']].map(([key, label]) => ({ key, label, count: rows.filter(f[key]).length }))} /><Card pad={false}>{!d ? <Skeleton /> : list.length ? <TaskRows rows={list} today={t} /> : <Empty title="Nothing here">{tab === 'late' ? 'No task is past its due date.' : 'New work appears here as soon as it is assigned to you.'}</Empty>}</Card></>;
}
