'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Link2, Upload } from 'lucide-react';
import { useApp } from '@/components/app-context';
import { Button, Card, Dialog, Empty, ErrorNote, PageHead, Skeleton, Table, Td, Th, cx } from '@/components/ui';
import type { Doc } from '@/config/types';
import { api, useApi } from '@/lib/api';
import { parseCsv, toDate, toNumber } from '@/lib/csv-parse';
import { daysBetween, fmtDate, fmtMoney, sum } from '@/lib/format';

export default function Bank() {
  const app = useApp(), { data: d, error, reload } = useApi('data/bank'), [line, setLine] = useState<Doc | null>(null), [busy, setBusy] = useState(false), [imp, setImp] = useState(false), may = app.is('accounts', 'director');
  const post = async (cmd: string, b: Doc) => { setBusy(true); try { const r = await api(`data/${cmd}`, b); app.toast(r.message); setLine(null); reload(); return true; } catch (e: any) { app.toast(e.message, 'bad'); return false; } finally { setBusy(false); } };
  const fits = (x: Doc) => !!line && Math.abs(x.amount - line.amount) < 0.005, openDocs = sum(d?.docs, (x: Doc) => x.amount);
  return (
    <>
      <PageHead title="Bank reconciliation" sub="Import the bank statement, then match each line to a posted receipt or payment of the same amount.">{may && <Button kind="primary" onClick={() => setImp(true)}><Upload size={16} />Import statement</Button>}</PageHead>
      {imp && <Import onClose={() => setImp(false)} onRows={async (rows) => { if (await post('bankImport', { rows })) setImp(false); }} busy={busy} />}
      {error ? <ErrorNote error={error} retry={reload} /> : !d ? <Skeleton /> : (
        <div className="space-y-4">
          <dl className="card grid gap-px overflow-hidden bg-line sm:grid-cols-3">{[['Balance in books', d.book], ['Not yet in bank', openDocs], ['Expected bank balance', d.book - openDocs]].map(([k, v]) => <div key={k as string} className="bg-surface px-4 py-3.5"><dt className="text-ink-2">{k}</dt><dd className="num text-[20px] font-bold">{fmtMoney(v)}</dd></div>)}</dl>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Card title="Bank statement, not matched" pad={false}>{!d.lines.length ? <Empty title="No open bank lines">Import a statement in CSV format to start.</Empty> : <ul className="border-t">{d.lines.map((l: Doc) => <li key={l._id} className="border-b last:border-0"><button type="button" disabled={!may} aria-pressed={line?._id === l._id} onClick={() => setLine(line?._id === l._id ? null : l)} className={cx('flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left', line?._id === l._id ? 'bg-brand-soft' : 'hover:bg-sunken')}><span className="min-w-0"><span className="block truncate">{l.description || 'No description'}</span><span className="num text-[13px] text-ink-2">{fmtDate(l.date)}</span></span><span className={cx('num font-semibold', l.amount < 0 && 'text-ink-2')}>{fmtMoney(l.amount)}</span></button></li>)}</ul>}</Card>
            <Card title={line ? `Match for ${fmtMoney(line.amount)}` : 'Receipts and payments, not reconciled'} pad={false}>{!d.docs.length ? <Empty title="Everything is reconciled" /> : <ul className="border-t">{[...d.docs].sort((a: Doc, b: Doc) => (line ? Number(fits(b)) - Number(fits(a)) || Math.abs(daysBetween(line.date, a.date)) - Math.abs(daysBetween(line.date, b.date)) : 0)).map((x: Doc) => <li key={x._id} className={cx('flex min-h-12 items-center justify-between gap-3 border-b px-4 py-2 last:border-0', line && !fits(x) && 'opacity-50')}><span className="min-w-0"><Link className="link ref" href={`/e/${x.entity}/${x._id}`}>{x.no}</Link><span className="block truncate text-[13px] text-ink-2">{fmtDate(x.date)} · {x.reference}</span></span><span className="flex items-center gap-3"><span className="num font-semibold">{fmtMoney(x.amount)}</span>{line && fits(x) && <Button size="sm" kind="primary" busy={busy} onClick={() => post('bankMatch', { line: line._id, entity: x.entity, id: x._id })}><Link2 size={15} />Match</Button>}</span></li>)}</ul>}{line && !d.docs.some(fits) && <p className="px-4 py-3 text-ink-2">No receipt or payment has this exact amount. Post it first, then match it.</p>}</Card>
          </div>
          {d.done.length > 0 && <Card title="Recently matched" pad={false}><Table head={<><Th>Bank date</Th><Th>Description</Th><Th>Document</Th><Th r>Amount</Th><Th /></>}>{d.done.map((l: Doc) => <tr key={l._id} className="border-t"><Td className="num">{fmtDate(l.date)}</Td><Td>{l.description}</Td><Td><Link className="link ref" href={`/e/${l.matched.entity}/${l.matched.id}`}>{l.matched.no}</Link></Td><Td r>{fmtMoney(l.amount)}</Td><Td>{may && <Button size="sm" kind="ghost" busy={busy} onClick={() => post('bankUnmatch', { line: l._id })}>Undo match</Button>}</Td></tr>)}</Table></Card>}
        </div>)}
    </>
  );
}
function Import({ onClose, onRows, busy }: { onClose: () => void; onRows: (r: Doc[]) => void; busy: boolean }) {
  const [text, setText] = useState(''), g = parseCsv(text), n = (s: string) => s.toLowerCase().replace(/[^a-z]/g, ''), hi = g.findIndex((r) => r.some((x) => /date/.test(n(x))) && r.some((x) => /amount|debit|credit|withdrawal|deposit/.test(n(x)))), h = hi >= 0 ? g[hi].map(n) : [], ix = (re: RegExp) => h.findIndex((x) => re.test(x));
  const di = ix(/date/), ti = ix(/description|narration|particular|remark|detail/), am = ix(/^amount|transactionamount/), dr = ix(/debit|withdrawal/), cr = ix(/credit|deposit/);
  const rows = hi < 0 ? [] : g.slice(hi + 1).map((r) => ({ date: toDate(r[di] ?? ''), description: ti >= 0 ? r[ti] ?? '' : '', amount: am >= 0 && (dr < 0 || cr < 0) ? toNumber(r[am] ?? '') ?? 0 : (toNumber(r[cr] ?? '') ?? 0) - Math.abs(toNumber(r[dr] ?? '') ?? 0) })).filter((r) => r.date && r.amount && !Number.isNaN(r.amount));
  return (
    <Dialog wide title="Import bank statement" onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" busy={busy} disabled={!rows.length} onClick={() => onRows(rows)}>Import {rows.length || ''} lines</Button></>}>
      <p className="text-ink-2">Download the statement from net banking as CSV or Excel. Choose the CSV file, or paste the cells including the header row. It needs a date and either debit and credit columns, or one amount column where payments are negative.</p>
      <input type="file" accept=".csv,.txt,.tsv,text/csv" aria-label="CSV file" className="mt-3 block w-full" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
      <textarea className="input mt-3 font-mono text-[13px]" rows={6} aria-label="Statement rows" placeholder={'Date\tNarration\tDebit\tCredit'} value={text} onChange={(e) => setText(e.target.value)} />
      {text && (hi < 0 ? <div className="mt-3"><ErrorNote error="No header row with a date and an amount was found." /></div> : <div className="mt-3 rounded-lg border"><Table head={<><Th>Date</Th><Th>Description</Th><Th r>Amount</Th></>}>{rows.slice(0, 5).map((r, i) => <tr key={i} className="border-t"><Td className="num">{fmtDate(r.date)}</Td><Td>{r.description}</Td><Td r>{fmtMoney(r.amount)}</Td></tr>)}</Table></div>)}
    </Dialog>
  );
}
