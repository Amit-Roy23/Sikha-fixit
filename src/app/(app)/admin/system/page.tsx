'use client';
import { useState } from 'react';
import { Download, Play } from 'lucide-react';
import { Only } from '@/components/admin-only';
import { useApp } from '@/components/app-context';
import { Button, Card, ErrorNote, PageHead, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, fmtNum } from '@/lib/format';

const mb = (n: number) => `${fmtNum(Math.round((n / 1048576) * 10) / 10)} MB`;
export default function Page() { return <Only><System /></Only>; }
function System() {
  const { toast } = useApp(), { data: d, error, reload } = useApi('data/system'), [busy, setBusy] = useState(false);
  if (error) return <ErrorNote error={error} retry={reload} />; if (!d) return <Skeleton rows={8} />;
  const run = async () => { setBusy(true); try { toast((await api('data/daily', {})).message); reload(); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  return (
    <>
      <PageHead title="Backup & system" sub="Download a copy of the data, check the daily automation and see how much is stored."><Button busy={busy} onClick={run}><Play size={16} />Run automation now</Button><a className="btn btn-primary" href="/api/backup" onClick={() => setTimeout(reload, 2500)}><Download size={16} />Download backup</a></PageHead>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card title="Status"><dl className="space-y-2.5">{[['Database', d.database], ['Data size', mb(d.dataSize)], ['Storage used', mb(d.storageSize)], ['Records in total', fmtNum(d.objects)], ['Last automation run', d.lastDaily ? fmtDateTime(d.lastDaily) : 'Not yet'], ['Server region', d.env.region]].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-ink-2">{k}</dt><dd className="font-medium">{v}</dd></div>)}</dl></Card>
          <Card title="Backups downloaded" pad={d.backups.length === 0}>{d.backups.length ? <ul className="border-t">{d.backups.map((b: Doc) => <li key={b._id} className="flex justify-between border-b px-4 py-2.5 last:border-0"><span>{b.byName}</span><span className="num text-ink-2">{fmtDateTime(b.at)}</span></li>)}</ul> : <p className="text-ink-2">No backup has been downloaded yet.</p>}</Card>
          <p className="text-ink-2">The download holds all records in JSON format, without passwords, and lists files without their contents. For automatic daily backups that include files, turn on Cloud Backup for the cluster in MongoDB Atlas.</p>
        </div>
        <Card title="Records" pad={false}><Table head={<><Th>Type</Th><Th r>Count</Th></>}>{d.counts.filter((x: Doc) => x.n).sort((a: Doc, b: Doc) => b.n - a.n).map((x: Doc) => <tr key={x.key} className="border-b last:border-0"><Td>{x.label}</Td><Td r>{fmtNum(x.n)}</Td></tr>)}</Table></Card>
      </div>
    </>
  );
}
