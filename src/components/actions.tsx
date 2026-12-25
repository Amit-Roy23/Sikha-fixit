'use client';
import { useState } from 'react';
import type { Action, Doc, Entity } from '@/config/types';
import { ApiError, uid } from '@/lib/api';
import { addDays, addMonths, today } from '@/lib/format';
import { getGeo, send } from '@/lib/offline';
import { defaultsFor, validate, type Errors } from '@/lib/validate';
import { useApp } from './app-context';
import { FormField, useWide } from './fields';
import { Button, Dialog, ErrorNote } from './ui';
import { blank } from './value';

function defaults(e: Entity, a: Action, doc: Doc): Doc {
  const fs = a.fields ?? [], d: Doc = defaultsFor(fs);
  for (const f of fs) {
    if (!a.transient && !blank(doc[f.key])) d[f.key] = doc[f.key];
    else if (f.type === 'date' && ['date', 'scheduledDate', 'poDate', 'startDate', 'actualEnd', 'leaveDate'].includes(f.key)) d[f.key] = today();
  }
  if (fs.some((f) => f.key === 'projectName')) d.projectName = doc.title; if (e.key === 'contracts' && a.key === 'createProject') d.name = doc.title;
  if (a.key === 'renew') { const s = addDays(doc.endDate, 1); Object.assign(d, { price: doc.price, startDate: s, endDate: addDays(addMonths(s, 12), -1) }); }
  if (a.key === 'invoice') d.charges = doc.amc || doc.ticket ? [] : [{ id: 'c1', description: doc.title, qty: 1, rate: null, gst: 18 }];
  return d;
}
/** Runs an action straight away, or opens its form when it needs input. */
export function useAction(e: Entity, doc: Doc | undefined, onDone: (r: Doc) => void) {
  const app = useApp(), [open, setOpen] = useState<{ a: Action; preset?: Doc } | null>(null), [busy, setBusy] = useState('');
  async function run(a: Action, input: Doc = {}, remarks = '') {
    if (a.fields?.some((f) => f.key === 'checkInGeo')) input = { ...input, checkInGeo: await getGeo() };
    const r = await send(`e/${e.key}/${doc!._id}/action`, { action: a.key, input, remarks, version: doc!.version, reqId: uid() }, a.offline ? { label: `${a.label} – ${doc!.no}`, doc: { entity: e.key, id: doc!._id, action: a.key } } : undefined);
    app.toast(r.queued ? 'Saved on this device. It will be sent when you are online.' : r.message ?? `${doc!.no}: ${a.label.toLowerCase()} done`); onDone(r); return r;
  }
  function start(a: Action, preset?: Doc) {
    if (a.fields?.some((f) => !f.hidden) || a.remarks || a.confirm) return setOpen({ a, preset });
    setBusy(a.key); run(a).catch((x) => { app.toast(x.message, 'bad'); if (x.status === 409) onDone({}); }).finally(() => setBusy(''));
  }
  return { start, busy, dialog: open && doc ? <ActionDialog key={open.a.key} e={e} a={open.a} doc={doc} preset={open.preset} onClose={() => setOpen(null)} run={run} /> : null };
}
function ActionDialog({ e, a, doc, preset, onClose, run }: { e: Entity; a: Action; doc: Doc; preset?: Doc; onClose: () => void; run: (a: Action, i: Doc, r: string) => Promise<Doc> }) {
  const app = useApp(), [v, setV] = useState<Doc>(() => ({ ...defaults(e, a, doc), ...preset })), [remarks, setRemarks] = useState(''), [errors, setErrors] = useState<Errors>({}), [fail, setFail] = useState(''), [busy, setBusy] = useState(false), fields = (a.fields ?? []).filter((f) => !f.hidden), wide = useWide('(min-width: 900px)');
  async function go() {
    const r = validate(fields, v, { masters: (n) => app.masters[n] }); if (a.remarks === 'required' && !remarks.trim()) r.errors.remarks = 'Remarks are required';
    setErrors(r.errors); if (Object.keys(r.errors).length) return setFail(Object.keys(r.errors).length > 1 ? 'Complete the marked fields.' : ''); setBusy(true); setFail('');
    try { await run(a, v, remarks); onClose(); } catch (x) { const er = x as ApiError; setErrors(er.fields ?? {}); setFail(er.message); setBusy(false); }
  }
  return (
    <Dialog title={`${a.label} · ${doc.no}`} wide={wide && fields.some((f) => f.type === 'table')} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind={a.tone === 'danger' ? 'danger' : 'primary'} busy={busy} onClick={go}>{a.label}</Button></>}>
      <form noValidate onSubmit={(x) => { x.preventDefault(); void go(); }} className="space-y-4">
        {a.confirm && <p className="rounded-lg bg-info-soft px-3.5 py-2.5">{a.confirm}</p>}
        {fail && <ErrorNote error={fail} />}
        {fields.length > 0 && <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">{fields.map((f) => <FormField key={f.key} f={f} value={v[f.key]} doc={{ ...doc, ...v }} errors={errors} onChange={(x) => { setV((o) => ({ ...o, [f.key]: x })); setErrors((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== f.key))); }} />)}</div>}
        {a.remarks && <FormField f={{ key: 'remarks', label: 'Remarks', type: 'textarea', required: a.remarks === 'required' }} value={remarks} doc={{}} errors={errors} onChange={(x) => { setRemarks(x); setErrors((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'remarks'))); }} />}
        {!fields.length && !a.remarks && !a.confirm && <p>{a.label}?</p>}
      </form>
    </Dialog>
  );
}
