'use client';
import { useState } from 'react';
import { NoticeRow } from '@/components/shell';
import { Button, Card, Empty, ErrorNote, PageHead, Skeleton, Tabs } from '@/components/ui';
import type { Doc } from '@/config/types';
import { api, useApi } from '@/lib/api';

export default function Alerts() {
  const { data: d, error, reload } = useApi('data/notifications'), [tab, setTab] = useState('unread'), rows: Doc[] = d?.rows ?? [], list = tab === 'unread' ? rows.filter((r) => !r.read) : rows;
  return <><PageHead title="Alerts" sub="Approvals, assignments, SLA warnings, renewals, expiries and low stock."><Button disabled={!rows.some((r) => !r.read)} onClick={() => api('data/readNotifications', {}).then(reload)}>Mark all read</Button></PageHead><Tabs value={tab} onChange={setTab} tabs={[{ key: 'unread', label: 'Unread', count: rows.filter((r) => !r.read).length }, { key: 'all', label: 'All', count: rows.length }]} />{error ? <ErrorNote error={error} retry={reload} /> : <Card pad={false}>{!d ? <Skeleton /> : list.length ? <ul>{list.map((n) => <NoticeRow key={n._id} n={n} onOpen={() => { if (!n.read) void api('data/readNotifications', { id: n._id }); }} />)}</ul> : <Empty title={tab === 'unread' ? 'No unread alerts' : 'No alerts yet'} />}</Card>}</>;
}
