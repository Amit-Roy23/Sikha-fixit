'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ACCOUNTS } from '@/config/accounts';
import { FieldInput } from '@/components/fields';
import { Empty, ErrorNote, PageHead, Pager, Skeleton, Table, Td, Th } from '@/components/ui';
import type { Doc } from '@/config/types';
import { qs, useApi } from '@/lib/api';
import { fmtDate, fmtMoney } from '@/lib/format';

const side = (n: number) => `${fmtMoney(Math.abs(n))} ${n >= 0 ? 'Dr' : 'Cr'}`;
export default function Ledger() {
  const sp = useSearchParams(), router = useRouter(), q = Object.fromEntries(sp), kind = q.kind ?? 'clients', { data: d, error, reload } = useApi(`data/ledger${qs({ ...q, kind: undefined })}`), set = (x: Doc) => router.replace(`/finance/ledger${qs({ ...q, page: undefined, ...x })}`, { scroll: false });
  let run = d?.opening ?? 0; const running = !!(q.account || q.party) && d?.page === 1;
  return (
    <>
      <PageHead title="Ledgers" sub="Double-entry journal. Choose an account, client or vendor to see its statement."><Link className="btn" href="/reports/trial-balance">Trial balance</Link><Link className="btn" href="/reports/profit-loss">Profit & loss</Link></PageHead>
      <section className="card">
        <div className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[1.2fr_.7fr_1.2fr_1.2fr_.8fr_.8fr]">
          <L t="Account"><select className="input" value={q.account ?? ''} onChange={(e) => set({ account: e.target.value })}><option value="">All accounts</option>{Object.entries(ACCOUNTS).map(([k, a]) => <option key={k} value={k}>{k} {a.name}</option>)}</select></L>
          <L t="Party type"><select className="input" value={kind} onChange={(e) => set({ kind: e.target.value, party: '' })}><option value="clients">Client</option><option value="vendors">Vendor</option><option value="users">Employee</option></select></L>
          <L t="Party" div><FieldInput f={{ key: 'party', label: 'Party', type: 'ref', ref: kind }} doc={{}} value={q.party ?? null} onChange={(v) => set({ party: v })} /></L>
          <L t="Project" div><FieldInput f={{ key: 'project', label: 'Project', type: 'ref', ref: 'projects' }} doc={{}} value={q.project ?? null} onChange={(v) => set({ project: v })} /></L>
          <L t="From"><input type="date" className="input" value={q.from ?? ''} onChange={(e) => set({ from: e.target.value })} /></L><L t="To"><input type="date" className="input" value={q.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></L>
        </div>
        {error ? <div className="p-3"><ErrorNote error={error} retry={reload} /></div> : !d ? <Skeleton /> : !d.rows.length && !d.opening ? <Empty title="No entries found">Entries appear when invoices, receipts, bills, payments, stock or payroll are posted.</Empty> : (
          <div className="border-t"><Table head={<><Th>Date</Th><Th>Document</Th><Th>Account</Th><Th>Party</Th><Th>Narration</Th><Th r>Debit</Th><Th r>Credit</Th>{running && <Th r>Balance</Th>}</>}>
            {q.from && <tr className="border-b bg-sunken font-semibold"><Td>{fmtDate(q.from)}</Td><Td>Opening balance</Td><Td /><Td /><Td /><Td /><Td />{running && <Td r>{side(d.opening)}</Td>}</tr>}
            {d.rows.map((r: Doc) => { run += (r.debit || 0) - (r.credit || 0); return <tr key={r._id} className="border-b"><Td className="num">{fmtDate(r.date)}</Td><Td><Link className="link ref" href={`/e/${r.entity}/${r.docId}`}>{r.no}</Link></Td><Td>{ACCOUNTS[r.account]?.name}</Td><Td>{d.parties[r.party] ?? '–'}</Td><Td className="max-w-md">{r.narration}{r.reversal && ' (reversal)'}</Td><Td r>{r.debit ? fmtMoney(r.debit) : ''}</Td><Td r>{r.credit ? fmtMoney(r.credit) : ''}</Td>{running && <Td r>{side(run)}</Td>}</tr>; })}
            <tr className="font-bold"><Td>Total</Td><Td /><Td /><Td /><Td>Closing {side(d.opening + d.debit - d.credit)}</Td><Td r>{fmtMoney(d.debit)}</Td><Td r>{fmtMoney(d.credit)}</Td>{running && <Td />}</tr>
          </Table><Pager page={d.page} limit={100} total={d.total} onPage={(p) => set({ page: p })} /></div>)}
      </section>
    </>
  );
}
const L = ({ t, children, div }: { t: string; children: React.ReactNode; div?: boolean }) => (div ? <div><span className="mb-1 block text-[13px] font-semibold">{t}</span>{children}</div> : <label className="block"><span className="mb-1 block text-[13px] font-semibold">{t}</span>{children}</label>);
