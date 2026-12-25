'use client';
import { Card, Empty, ErrorNote, PageHead, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { useApi } from '@/lib/api';
import { fmtDateTime, fmtNum } from '@/lib/format';

const filters = (s = '') => { let o: Doc; try { o = JSON.parse(s); } catch { o = Object.fromEntries(new URLSearchParams(s)); } return Object.entries(o).filter(([k, v]) => v && !['page', 'limit', 'sort', 'dir', 'format'].includes(k)).map(([k, v]) => `${k.replace(/^f\./, '')}: ${/^[\da-f]{24}$/.test(String(v)) ? 'selected' : v}`).join(', '); };
export default function Exports() {
  const { data: d, error, reload } = useApi('data/exports');
  return <><PageHead title="Export history" sub="Who exported which data, and when." />{error ? <ErrorNote error={error} retry={reload} /> : <Card pad={false}>{!d ? <Skeleton /> : !d.rows.length ? <Empty title="No exports yet" /> : <Table head={<><Th>Date</Th><Th>Exported by</Th><Th>Data</Th><Th r>Rows</Th><Th>Filters</Th></>}>{d.rows.map((r: Doc) => <tr key={r._id} className="border-b last:border-0"><Td className="num">{fmtDateTime(r.at)}</Td><Td>{r.byName}</Td><Td>{r.name}<span className="text-ink-2"> ({r.kind})</span></Td><Td r>{fmtNum(r.rows)}</Td><Td className="max-w-md break-words text-ink-2">{filters(r.filters) || 'None'}</Td></tr>)}</Table>}</Card>}</>;
}
