'use client';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Gate } from '@/components/gate';
import { Button, ErrorNote, Meter, Spinner } from '@/components/ui';
import { roleLabel } from '@/config/roles';
import { api, type ApiError } from '@/lib/api';
import { clearCaches } from '@/lib/offline';

const GROUPS: [string, [string, string][]][] = [
  ['Management', [['director', 'Dashboard, approvals and profit'], ['super_admin', 'Users, permissions and settings'], ['accounts', 'Invoices, payments and ledgers'], ['hr', 'Attendance, leave and payroll'], ['auditor', 'Read-only access']]],
  ['Construction', [['bd', 'Leads, quotations and tenders'], ['estimator', 'BOQ, rates and measurement checks'], ['pm', 'Schedule, progress and site team'], ['site', 'Daily reports and measurements'], ['purchase', 'RFQ, vendors and purchase orders'], ['store', 'Goods receipt, issue and stock']]],
  ['Maintenance', [['amc', 'AMC, visits and complaints'], ['tech', 'Assigned jobs and checklists'], ['client', 'Client portal: raise and track complaints']]],
];
export function DemoLogin({ ready }: { ready: boolean }) {
  const [done, setDone] = useState(ready), [pct, setPct] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState('');
  const prepare = useCallback(async (alive: () => boolean) => {
    setErr('');
    try { for (;;) { const t = Date.now(), r = await api('demo', {}); if (!alive()) return; setPct((r.done / r.total) * 100); if (r.done >= r.total) return setDone(true); if (Date.now() - t < 1000) await new Promise((x) => setTimeout(x, 1500)); if (!alive()) return; } } catch (e) { if (alive()) setErr((e as ApiError).message); }
  }, []);
  useEffect(() => { if (ready) return; let on = true; void prepare(() => on); return () => { on = false; }; }, [ready, prepare]);
  const enter = async (role: string) => { setBusy(role); setErr(''); try { await api('demo', { role }); await clearCaches().catch(() => {}); location.href = '/dashboard'; } catch (e) { setErr((e as ApiError).message); setBusy(''); } };
  if (!done) return <Gate><h1 className="text-[26px] font-bold">Preparing the demo</h1><p className="mt-2 mb-5 text-ink-2">Loading sample clients, projects, stock and contracts. This happens only once and takes about a minute.</p>{err ? <div className="space-y-3"><ErrorNote error={err} /><Button kind="primary" onClick={() => prepare(() => true)}>Try again</Button></div> : <div role="status" aria-label={`${Math.round(pct)}% ready`}><Meter value={Math.max(4, pct)} tone="var(--brand)" /></div>}</Gate>;
  return (
    <Gate wide>
      <h1 className="text-[26px] font-bold tracking-[-.01em]">Demo sign in</h1><p className="mt-1 text-ink-2">Choose a role to see the system as that person. No password is needed. All data here is sample data.</p>
      {err && <div className="mt-4"><ErrorNote error={err} /></div>}
      {GROUPS.map(([g, rows]) => <section key={g} className="mt-5"><h2 className="mb-1.5 font-bold">{g}</h2><ul className="grid gap-2 sm:grid-cols-2">{rows.map(([r, d]) => <li key={r}><button type="button" disabled={!!busy} onClick={() => enter(r)} className="card flex h-full min-h-13 w-full items-center gap-3 px-3.5 py-2 text-left hover:border-brand hover:bg-brand-soft disabled:opacity-60"><span className="flex-1"><span className="block font-semibold">{roleLabel(r)}</span><span className="block text-[13px] text-ink-2">{d}</span></span>{busy === r ? <Spinner /> : <ChevronRight size={17} className="text-ink-3" />}</button></li>)}</ul></section>)}
    </Gate>
  );
}
