'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Doc, Entity, Field } from '@/config/types';
import { compute } from '@/config/compute';
import { api, uid, type ApiError } from '@/lib/api';
import { send } from '@/lib/offline';
import { today } from '@/lib/format';
import { defaultsFor, validate, type Errors } from '@/lib/validate';
import { useApp } from './app-context';
import { FormField, type Choice } from './fields';
import { Button, ErrorNote, PageHead, cx } from './ui';
import { FieldValue, blank, isNum } from './value';

/** Dates that are almost always today when a record is created. */
const TODAY = ['date', 'at'];
export function groupSections(fields: Field[]) { const m = new Map<string, Field[]>(); for (const f of fields) { const k = f.section ?? ''; m.set(k, [...(m.get(k) ?? []), f]); } return [...m]; }

export function RecordForm({ e, doc, prefill = {} }: { e: Entity; doc?: Doc; prefill?: Doc }) {
  const app = useApp(), router = useRouter(), all = app.fields(e), client = app.me.role === 'client';
  const fields = useMemo(() => (client ? all.filter((f) => e.portal?.create?.includes(f.key)) : all), [all, client, e]);
  const [v, setV] = useState<Doc>(() => {
    if (doc) return doc;
    const d: Doc = { ...defaultsFor(fields), ...(fields.find((f) => f.key === 'owner' && f.ref === 'users') ? { owner: app.me.id } : {}) };
    for (const f of fields) { if (TODAY.includes(f.key) && f.type === 'date') d[f.key] = today(); if (prefill[f.key] !== undefined && !f.readOnly) d[f.key] = f.type === 'refs' || f.type === 'multi' ? String(prefill[f.key]).split(',') : f.type === 'bool' ? prefill[f.key] === 'true' : isNum(f) ? Number(prefill[f.key]) : prefill[f.key]; }
    if (e.key === 'expenses' || e.key === 'equipmentLogs') d.date = today();
    return d;
  });
  const [errors, setErrors] = useState<Errors>({}), [busy, setBusy] = useState<string | null>(null), [fail, setFail] = useState(''), dirty = useRef(false), reqId = useRef(uid()), form = useRef<HTMLFormElement>(null);
  const shown = useMemo(() => compute(e.key, v), [e.key, v]);
  useEffect(() => { const f = (x: BeforeUnloadEvent) => { if (dirty.current) x.preventDefault(); }; addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f); }, []);

  function set(f: Field, val: any, c?: Choice) {
    dirty.current = true;
    setErrors((x) => { if (!Object.keys(x).some((k) => k === f.key || k.startsWith(f.key + '.'))) return x; return Object.fromEntries(Object.entries(x).filter(([k]) => k !== f.key && (f.type === 'table' || !k.startsWith(f.key + '.')))); });
    setV((old) => {
      const n: Doc = { ...old, [f.key]: val };
      // A changed parent makes the records chosen under it invalid.
      if (old[f.key] !== val) for (const g of fields) { if (g.dep && Object.values(g.dep).includes(f.key) && !blank(n[g.key])) n[g.key] = g.type === 'refs' ? [] : null; if (g.lineOf?.field === f.key) n[g.key] = null; }
      if (c?.data) for (const g of fields) if (g.key !== f.key && !g.readOnly && g.type === 'ref' && blank(n[g.key]) && c.data[g.key]) n[g.key] = c.data[g.key];
      return n;
    });
    if (c && ['rfq', 'purchaseOrder', 'materialRequest'].includes(f.key)) void copyLines(f.key, c._id);
  }
  /** A quote, receipt or bill starts from the lines of its source. */
  async function copyLines(key: string, id: string) {
    if (!fields.some((f) => f.key === 'lines')) return;
    try {
      const src = (await api(`e/${key === 'rfq' ? 'rfqs' : key === 'purchaseOrder' ? 'purchaseOrders' : 'materialRequests'}/${id}`)).doc;
      const rows = (src.lines ?? []).map((l: Doc) => {
        if (e.key === 'vendorQuotes') return { item: l.item, qty: l.qty, gst: 18 };
        if (e.key === 'grns') return { item: l.item, received: Math.max(0, l.qty - (l.receivedQty || 0)), rejected: 0 };
        if (e.key === 'vendorBills') return { item: l.item, qty: Math.max(0, (l.receivedQty || 0) - (l.billedQty || 0)), rate: l.rate, gst: l.gst };
        if (e.key === 'stockTxns') return { item: l.item, qty: Math.max(0, l.qty - (l.issuedQty || 0)) };
        return { item: l.item, qty: l.qty };
      }).filter((l: Doc) => (l.received ?? l.qty) > 0);
      setV((o) => (o.lines?.some((l: Doc) => l.item) ? o : { ...o, lines: rows.map((r: Doc, i: number) => ({ ...r, id: `s${i}${Date.now().toString(36)}` })) }));
    } catch { /* the user can still add the rows */ }
  }
  useEffect(() => { if (doc) return; for (const k of ['rfq', 'purchaseOrder', 'materialRequest']) if (prefill[k] && fields.some((f) => f.key === k)) void copyLines(k, String(prefill[k])); const p = prefill.project ?? null; if (p) api(`lookup/projects?ids=${p}`).then((r) => { const d = r.rows[0]?.data; if (d) setV((o) => { const n = { ...o }; for (const k of ['client', 'property']) if (blank(n[k]) && d[k] && fields.some((f) => f.key === k && !f.readOnly)) n[k] = d[k]; return n; }); }).catch(() => {}); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function showErrors(er: Errors, msg?: string) { setErrors(er); setFail(msg ?? ''); requestAnimationFrame(() => { const el = form.current?.querySelector<HTMLElement>('[data-error] [aria-invalid="true"], [data-error] .input, [aria-invalid="true"]'); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.focus({ preventScroll: true }); }); }
  async function save(then?: 'submit') {
    const r = validate(fields, v, { masters: (n) => (n === '@approvals' ? undefined : app.masters[n]) });
    if (e.key === 'users' && !doc && !v.password) r.errors.password = 'Password is required';
    if (Object.keys(r.errors).length) return showErrors(r.errors, `${Object.keys(r.errors).length} field(s) need attention.`);
    setBusy(then ?? 'save'); setFail('');
    try {
      const data = Object.fromEntries(fields.filter((f) => !f.readOnly).map((f) => [f.key, v[f.key] ?? null])); if (doc && e.key === 'users' && !data.password) delete data.password;
      let d: Doc;
      if (doc) d = (await api(`e/${e.key}/${doc._id}`, { data, version: doc.version }, 'PATCH')).doc;
      else {
        const res = await send(`e/${e.key}`, { data, reqId: reqId.current }, e.offline ? { label: `New ${e.label.toLowerCase()}` } : undefined);
        if (res.queued) { dirty.current = false; app.toast('Saved on this device. It will be sent when you are online.'); router.push(`/e/${e.key}`); return; }
        d = res.doc;
      }
      dirty.current = false;
      if (then === 'submit') { try { await api(`e/${e.key}/${d._id}/action`, { action: 'submit', version: d.version, reqId: uid() }); app.toast(`${d.no} submitted for approval`); } catch (x: any) { app.toast(`${d.no} was saved but not submitted: ${x.message}`, 'bad'); } } else app.toast(`${d.no} saved`);
      router.push(`/e/${e.key}/${d._id}`); router.refresh();
    } catch (x) { const er = x as ApiError; showErrors(er.fields ?? {}, er.message); } finally { setBusy(null); }
  }
  const canSubmit = e.actions.some((a) => a.kind === 'submit' && Array.isArray(a.from) && a.from.includes(doc?.status ?? e.statuses[0]) && (!a.roles || a.roles.includes(app.me.role))), totals = all.filter((f) => f.readOnly && !f.columns && f.type === 'money' && !blank(shown[f.key]) && shown[f.key] !== 0);
  const headline = ['total', 'net', 'receivable', 'amount', 'grossSalary', 'estimatedValue', 'rate', 'budget'].map((k) => totals.find((f) => f.key === k)).find(Boolean);
  return (
    <form ref={form} noValidate onSubmit={(x) => { x.preventDefault(); void save(); }}>
      <PageHead back={{ href: doc ? `/e/${e.key}/${doc._id}` : `/e/${e.key}`, label: doc ? doc.no : e.plural }} title={doc ? `Edit ${doc.no}` : `New ${e.label.toLowerCase()}`} sub={!doc ? e.help : undefined} />
      {fail && <div className="mb-4"><ErrorNote error={fail} /></div>}
      <div className="space-y-4">
        {groupSections(fields).map(([name, fs]) => {
          const show = fs.filter((f) => !f.readOnly || !blank(shown[f.key])); if (!show.some((f) => !f.readOnly) && !doc && !show.length) return null; if (!show.some((f) => !f.readOnly) && !show.some((f) => isNum(f) && shown[f.key] !== v[f.key])) return null;
          const wide = show.some((f) => f.type === 'table'); return <section key={name} className={cx('card grid gap-x-8 gap-y-3 p-4 sm:p-5', !wide && 'xl:grid-cols-[200px_minmax(0,820px)]')}><h2 className="text-[15.5px] font-bold">{name || (groupSections(fields).length > 1 ? 'More details' : 'Details')}</h2><div className="grid min-w-0 gap-x-5 gap-y-4 sm:grid-cols-2">{show.map((f) => (f.readOnly ? (f.type === 'table' || (!isNum(f) && !doc) ? null : <div key={f.key} className="min-w-0"><span className="mb-1 block font-semibold text-ink-2">{f.label}</span><span className="flex min-h-[38px] items-center"><FieldValue f={f} v={shown[f.key]} compact /></span></div>) : <FormField key={f.key} f={f} value={f.type === 'table' ? shown[f.key] : v[f.key]} doc={v} errors={errors} onChange={(x, c) => set(f, x, c)} />))}</div></section>;
        })}
      </div>
      <div className="sticky bottom-0 z-20 -mx-4 mt-5 flex flex-wrap items-center gap-2 border-t bg-surface px-4 py-3 max-lg:bottom-[calc(60px+env(safe-area-inset-bottom))] sm:-mx-6 sm:px-6">
        {headline && <span className="mr-auto"><span className="text-ink-2">{headline.label} </span><b className="num text-base"><FieldValue f={headline} v={shown[headline.key]} /></b></span>}
        <span className="ml-auto flex flex-wrap gap-2"><Button onClick={() => { dirty.current = false; router.back(); }}>Cancel</Button><Button type="submit" kind={canSubmit ? undefined : 'primary'} busy={busy === 'save'} disabled={!!busy}>{client ? 'Send' : canSubmit ? 'Save draft' : 'Save'}</Button>{canSubmit && <Button kind="primary" busy={busy === 'submit'} disabled={!!busy} onClick={() => save('submit')}>Save & submit</Button>}</span>
      </div>
    </form>
  );
}
