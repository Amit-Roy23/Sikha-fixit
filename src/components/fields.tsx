'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Camera, ChevronDown, ClipboardPaste, Copy, Eye, EyeOff, Plus, Search, Trash2, X } from 'lucide-react';
import type { Doc, Field } from '@/config/types';
import { APPROVAL_ENTITIES, getEntity } from '@/config';
import { roleLabel } from '@/config/roles';
import { api, qs } from '@/lib/api';
import { parseCsv, toDate, toNumber } from '@/lib/csv-parse';
import { getGeo, putBlob, upload } from '@/lib/offline';
import { defaultsFor, rowId, type Errors } from '@/lib/validate';
import { fmtNum } from '@/lib/format';
import { useApp } from './app-context';
import { Button, Dialog, Spinner, cx } from './ui';
import { Files, FieldValue, blank, isNum, textOf, type Refs } from './value';

export interface Choice { _id: string; no?: string; label: string; status?: string; data?: Doc }
const known = new Map<string, Choice>();
export const seedRefs = (refs: Refs) => { for (const [k, r] of Object.entries(refs)) if (!known.has(k)) known.set(k, { _id: k, no: r.no, label: r.label }); };

interface P { f: Field; value: any; doc: Doc; row?: Doc; onChange: (v: any, picked?: Choice) => void; error?: string; errors?: Errors; path?: string; id?: string; describedBy?: string }

export function useWide(q = '(min-width: 768px)') { const [w, set] = useState(true); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [q]); return w; }

/** Local ISO minute for datetime-local inputs. */
const toLocal = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(+d) ? '' : new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };

export function FieldInput(p: P) {
  const { f, value, onChange, error, id, describedBy } = p, { masters } = useApp();
  const a = { id, className: 'input', 'aria-invalid': !!error, 'aria-describedby': describedBy, 'aria-required': f.required, 'aria-label': id ? undefined : f.label };
  switch (f.type) {
    case 'textarea': return <textarea {...a} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'number': case 'money': case 'percent': return <NumberInput a={a} f={f} value={value} onChange={onChange} />;
    case 'date': case 'month': case 'time': return <input {...a} type={f.type} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />;
    case 'datetime': return <input {...a} type="datetime-local" value={toLocal(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
    case 'bool': return <label className="inline-flex min-h-[38px] items-center gap-2.5"><input id={id} type="checkbox" className="size-[18px] accent-[var(--brand)]" checked={!!value} onChange={(e) => onChange(e.target.checked)} aria-label={id ? undefined : f.label} /><span className={p.row ? 'sr-only' : ''}>Yes</span></label>;
    case 'select': {
      const o = f.master === '@approvals' ? APPROVAL_ENTITIES : f.master ? masters[f.master] ?? [] : f.options ?? [], show = (x: string) => (f.key === 'role' ? roleLabel(x) : f.master === '@approvals' ? getEntity(x)!.label : x);
      return <select {...a} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">{f.required ? 'Choose…' : '–'}</option>{value && !o.includes(value) && <option>{value}</option>}{o.map((x) => <option key={x} value={x}>{show(x)}</option>)}</select>;
    }
    case 'multi': return <div className="flex flex-wrap gap-x-5 gap-y-1.5" id={id}>{(f.options ?? []).map((x) => <label key={x} className="inline-flex min-h-8 items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={(value ?? []).includes(x)} onChange={(e) => onChange(e.target.checked ? [...(value ?? []), x] : value.filter((y: string) => y !== x))} />{f.key === 'roles' ? roleLabel(x) : x}</label>)}</div>;
    case 'ref': case 'line': return <Picker {...p} a={a} />;
    case 'refs': return <MultiPicker {...p} a={a} />;
    case 'files': return <FilePicker f={f} value={value ?? []} onChange={onChange} id={id} />;
    case 'table': return <TableEditor {...p} />;
    case 'password': return <Password a={a} value={value} onChange={onChange} />;
    default: return <input {...a} type={f.type === 'email' ? 'email' : f.type === 'phone' ? 'tel' : 'text'} autoCapitalize={f.type === 'email' ? 'none' : undefined} autoComplete="off" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
}
/** Keeps what the user typed ("12.") while passing numbers up. */
function NumberInput({ a, f, value, onChange }: { a: any; f: Field; value: any; onChange: (v: any) => void }) {
  const [t, set] = useState<string | null>(null), shown = t ?? (blank(value) ? '' : String(value));
  return <input {...a} className="input num text-right" inputMode="decimal" value={shown} placeholder={f.type === 'money' ? '0.00' : ''} onFocus={(e) => { set(shown); const el = e.target; requestAnimationFrame(() => el.select()); }} onBlur={() => set(null)} onChange={(e) => { const s = e.target.value; if (!/^-?[\d,]*\.?\d*$/.test(s)) return; set(s); const c = s.replace(/,/g, ''); onChange(c === '' ? null : c === '-' || c === '.' || c === '-.' ? null : Number(c)); }} />;
}
export function Password({ a = {}, value, onChange, auto = 'new-password' }: { a?: any; value: any; onChange: (v: string) => void; auto?: string }) {
  const [show, set] = useState(false);
  return <span className="relative block"><input {...a} className="input pr-11" type={show ? 'text' : 'password'} autoComplete={auto} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /><button type="button" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-2" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => set(!show)}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>;
}

/* ------------------------------------------------------- record pickers */
async function fetchChoices(f: Field, doc: Doc, row: Doc | undefined, q: string): Promise<Choice[]> {
  if (f.type === 'line') {
    const rec = row?.[f.lineOf!.field] ?? doc[f.lineOf!.field]; if (!rec) return [];
    const ent = f.lineOf!.field === 'subcontract' ? 'subcontracts' : 'projects', r = await api(`data/lines${qs({ entity: ent, id: rec, path: f.lineOf!.path })}`);
    return r.rows.map((x: Doc) => ({ _id: x.id, label: x.label, data: x })).filter((x: Choice) => !q || x.label.toLowerCase().includes(q.toLowerCase()));
  }
  const w: Doc = {}; for (const [k, v] of Object.entries(f.where ?? {})) w[`w.${k}`] = Array.isArray(v) ? v.join('|') : v;
  for (const [k, from] of Object.entries(f.dep ?? {})) { const v = row?.[from] ?? doc[from]; if (v) w[`w.${k}`] = v; }
  return (await api(`lookup/${f.ref}${qs({ q, ...w, ...(f.key === 'toStore' || f.key === 'store' ? { any: 1 } : {}) })}`)).rows;
}
function useLabels(f: Field, ids: string[]) {
  const [, tick] = useState(0), key = ids.filter((i) => !known.has(i)).join(',');
  useEffect(() => { if (!key || f.type === 'line' || !f.ref) return; let on = true; api(`lookup/${f.ref}${qs({ ids: key })}`).then((r) => { for (const x of r.rows) known.set(x._id, x); if (on) tick((n) => n + 1); }).catch(() => {}); return () => { on = false; }; }, [key, f.ref, f.type]);
}
function Options({ f, doc, row, onPick, onClose, anchor, exclude = [] }: { f: Field; doc: Doc; row?: Doc; onPick: (c: Choice) => void; onClose: () => void; anchor: HTMLElement; exclude?: string[] }) {
  const { can } = useApp(), [q, setQ] = useState(''), [list, setList] = useState<Choice[] | null>(null), [err, setErr] = useState(''), [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null), cb = useRef(onClose); cb.current = onClose;
  const need = f.type === 'line' ? f.lineOf!.field : Object.values(f.dep ?? {})[0], waiting = f.type === 'line' && !(row?.[need!] ?? doc[need!]);
  useEffect(() => { let on = true; const t = setTimeout(() => fetchChoices(f, doc, row, q).then((r) => { if (on) { r.forEach((x) => known.set(x._id, x)); setList(r); setErr(''); setAt(0); } }, (e) => on && setErr(e.message)), q ? 220 : 0); return () => { on = false; clearTimeout(t); }; /* the form cannot change while the list is open */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const r = anchor.getBoundingClientRect(), w = Math.min(Math.max(r.width, 300), innerWidth - 16), below = innerHeight - r.bottom > 300 || r.top < 300;
  useEffect(() => { const out = (e: Event) => { if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) cb.current(); }, sc = (e: Event) => { if (!box.current?.contains(e.target as Node)) cb.current(); }; document.addEventListener('pointerdown', out); if (matchMedia('(pointer: fine)').matches) addEventListener('scroll', sc, true); return () => { document.removeEventListener('pointerdown', out); removeEventListener('scroll', sc, true); }; }, [anchor]);
  const rows = (list ?? []).filter((x) => !exclude.includes(x._id)), pick = (c?: Choice) => c && onPick(c), create = f.ref && f.ref !== 'users' && can(f.ref, 'create') ? getEntity(f.ref) : null;
  return (
    <div ref={box} className="menu fixed z-[70] flex max-h-72 flex-col" style={{ width: w, left: Math.min(Math.max(8, r.left), innerWidth - w - 8), ...(below ? { top: r.bottom + 4 } : { bottom: innerHeight - r.top + 4 }) }}>
      <label className="flex items-center gap-2 border-b px-3"><Search size={16} className="text-ink-3" /><input autoFocus role="combobox" aria-expanded aria-label={`Search ${f.label}`} className="min-h-11 w-full bg-transparent text-[16px] outline-none sm:text-[14px]" placeholder="Search by name or number" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(at + 1, rows.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(at - 1, 0)); } else if (e.key === 'Enter') { e.preventDefault(); pick(rows[at]); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } else if (e.key === 'Tab') onClose(); }} />{!list && !err && !waiting && <Spinner size={15} />}</label>
      <ul role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {rows.map((x, i) => <li key={x._id} role="option" aria-selected={i === at}><button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => pick(x)} className={cx('flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left', i === at && 'bg-sunken')}><span className="min-w-0 font-medium">{x.label}</span>{x.no && x.no !== x.label && <span className="ref shrink-0 text-[12.5px] text-ink-2">{x.no}</span>}</button></li>)}
        {err && <li className="px-2.5 py-2 text-bad">{err}</li>}
        {waiting && <li className="px-2.5 py-2 text-ink-2">Choose the {need === 'subcontract' ? 'subcontract order' : 'project'} first.</li>}
        {list && !rows.length && !waiting && <li className="px-2.5 py-2 text-ink-2">Nothing found{f.where?.status && !q ? `. Only ${[f.where.status].flat().join(' / ')} records can be chosen here` : ''}.</li>}
      </ul>
      {create && <a href={`/e/${create.key}/new`} target="_blank" rel="noreferrer" className="link flex min-h-10 items-center gap-2 border-t px-4"><Plus size={15} />New {create.label.toLowerCase()} (opens a new tab)</a>}
    </div>
  );
}
function Picker({ f, value, doc, row, onChange, a }: P & { a: any }) {
  const btn = useRef<HTMLButtonElement>(null), [open, set] = useState(false); useLabels(f, value ? [value] : []);
  const c = value ? known.get(value) : null;
  return (
    <span className="relative block">
      <button ref={btn} type="button" {...a} aria-label={a['aria-label'] ? `${f.label}: ${c?.label ?? 'choose'}` : undefined} onClick={() => set(!open)} className="input flex items-center justify-between gap-2 text-left"><span className={cx('min-w-0 truncate', !value && 'text-ink-3', value && !f.required && 'pr-5')}>{value ? c?.label ?? 'Loading…' : f.required ? 'Choose…' : 'Choose (optional)'}</span><ChevronDown size={16} className="shrink-0 text-ink-3" /></button>
      {value && !f.required && <button type="button" aria-label={`Clear ${f.label}`} onClick={() => onChange(null)} className="absolute inset-y-0 right-8 flex w-7 items-center justify-center text-ink-3 hover:text-ink"><X size={15} /></button>}
      {open && <Options f={f} doc={doc} row={row} anchor={btn.current!} onClose={() => set(false)} onPick={(x) => { set(false); onChange(x._id, x); btn.current?.focus(); }} />}
    </span>
  );
}
function MultiPicker({ f, value, doc, row, onChange, a }: P & { a: any }) {
  const btn = useRef<HTMLButtonElement>(null), [open, set] = useState(false), v: string[] = value ?? []; useLabels(f, v);
  return (
    <div>
      {v.length > 0 && <ul className="mb-2 flex flex-wrap gap-1.5">{v.map((x) => <li key={x} className="inline-flex min-h-8 items-center gap-1 rounded-md bg-mute-soft pl-2.5 font-medium">{known.get(x)?.label ?? '…'}<button type="button" aria-label={`Remove ${known.get(x)?.label ?? ''}`} className="flex size-8 items-center justify-center text-ink-2 hover:text-ink" onClick={() => onChange(v.filter((y) => y !== x))}><X size={14} /></button></li>)}</ul>}
      <button ref={btn} type="button" {...a} className="input flex items-center justify-between text-left text-ink-2" onClick={() => set(!open)}>Add {f.label.toLowerCase()}<Plus size={16} /></button>
      {open && <Options f={f} doc={doc} row={row} exclude={v} anchor={btn.current!} onClose={() => set(false)} onPick={(x) => { set(false); onChange([...v, x._id], x); }} />}
    </div>
  );
}

/* --------------------------------------------------------------- files */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400_000) return file;
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 1920 / Math.max(b.width, b.height)), cv = document.createElement('canvas'); cv.width = Math.round(b.width * k); cv.height = Math.round(b.height * k);
    cv.getContext('2d')!.drawImage(b, 0, 0, cv.width, cv.height); const out = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/jpeg', 0.82)); return out && out.size < file.size ? out : file;
  } catch { return file; }
}
function FilePicker({ f, value, onChange, id }: { f: Field; value: Doc[]; onChange: (v: any) => void; id?: string }) {
  const { toast } = useApp(), [busy, setBusy] = useState(0), input = useRef<HTMLInputElement>(null), photo = /photo/i.test(f.key), now = useRef(value); now.current = value;
  async function add(list: FileList | null) {
    const files = [...(list ?? [])]; if (input.current) input.current.value = ''; if (!files.length) return; setBusy(files.length);
    const geo = photo ? await getGeo() : null;
    for (const file of files) {
      try {
        const b = await shrink(file), name = b.type === 'image/jpeg' && !/\.jpe?g$/i.test(file.name) ? file.name.replace(/\.\w+$/, '') + '.jpg' : file.name, meta = photo ? { takenAt: new Date(Date.now() - file.lastModified < 864e5 && file.lastModified ? file.lastModified : Date.now()).toISOString(), ...(geo ? { geo } : {}) } : {};
        let r: Doc; const keep = async () => ({ id: await putBlob(b), name, type: b.type, size: b.size });
        if (navigator.onLine) r = await upload(b, name).catch((e) => { if (e.status === 0) return keep(); throw e; }); else r = await keep();
        const next = [...now.current, { ...r, ...meta }]; now.current = next; onChange(next);
      } catch (e: any) { toast(`${file.name}: ${e.message}`, 'bad'); }
      setBusy((n) => n - 1);
    }
  }
  return (
    <div>
      <input ref={input} id={id} type="file" multiple className="sr-only" tabIndex={-1} accept={photo ? 'image/*,video/*' : undefined} onChange={(e) => add(e.target.files)} />
      <Button onClick={() => input.current?.click()} busy={busy > 0} size="sm">{!busy && (photo ? <Camera size={16} /> : <Plus size={16} />)}{busy ? `Adding ${busy}…` : photo ? 'Add photos' : 'Add files'}</Button>
      {value.length > 0 && <div className="mt-3 space-y-2"><Files files={value} /><ul className="flex flex-wrap gap-x-4 gap-y-1">{value.map((x) => <li key={x.id}><button type="button" className="inline-flex items-center gap-1 text-[13px] text-ink-2 hover:text-bad" onClick={() => onChange(value.filter((y) => y.id !== x.id))}><X size={13} />Remove {x.name}</button></li>)}</ul></div>}
    </div>
  );
}

/* --------------------------------------------------------------- tables */
const PAGE = 40;
/** Copies details of a picked record into empty cells of the same row. */
function fill(cols: Field[], row: Doc, key: string, c?: Choice): Doc {
  if (!c?.data) return row; const d: Doc = { ...c.data }; if (d.stdRate !== undefined) d.rate = d.stdRate; const out = { ...row };
  if (key === 'rateItem') d.description = c.label; if (key === 'boqLine' || key === 'line') delete d.qty;
  if (['invoice', 'vendorBill', 'subBill', 'payroll'].includes(key)) d.amount = d.balance; if (key === 'expense') d.amount = d.total;
  for (const x of cols) if (!x.readOnly && x.key !== key && d[x.key] !== undefined && d[x.key] !== null && (blank(out[x.key]) || key === 'rateItem' || x.key === 'gst' || x.key === 'unit')) out[x.key] = d[x.key];
  return out;
}
function TableEditor({ f, value, doc, onChange, errors = {}, path = f.key, error }: P) {
  const rows: Doc[] = value ?? [], cols = (f.columns ?? []).filter((x) => !x.hidden), fixed = !!cols[0]?.readOnly, wide = useWide('(min-width: 900px)'), [page, setPage] = useState(0), [paste, setPaste] = useState(false);
  const last = Math.max(0, Math.ceil(rows.length / PAGE) - 1), pg = Math.min(page, last), view = rows.slice(pg * PAGE, (pg + 1) * PAGE), canPaste = !fixed && cols.filter((x) => !x.readOnly && !['ref', 'refs', 'line', 'files'].includes(x.type)).length >= 3;
  const set = (i: number, key: string, v: any, c?: Choice) => onChange(rows.map((r, n) => (n === i ? fill(cols, { ...r, [key]: v }, key, c) : r)));
  const add = (r: Doc = defaultsFor(cols)) => { onChange([...rows, { ...r, id: rowId() }]); setPage(Math.floor(rows.length / PAGE)); };
  const cell = (x: Field, r: Doc, i: number) => { const e = errors[`${path}.${i}.${x.key}`]; return x.readOnly ? <span className={cx('block py-1.5', isNum(x) && 'num text-right')}><FieldValue f={x} v={r[x.key] ?? null} refs={Object.fromEntries([...known].map(([k, c]) => [k, { no: c.no ?? '', label: c.label, entity: '' }]))} compact /></span> : <><FieldInput f={x} value={r[x.key]} doc={doc} row={r} onChange={(v, c) => set(i, x.key, v, c)} error={e} />{e && <span className="mt-0.5 block text-[12.5px] font-medium text-bad">{e.replace(/^Row \d+: /, '')}</span>}</>; };
  const width = (x: Field) => (['ref', 'line'].includes(x.type) ? 210 : /description|check$|item$|criteria/i.test(x.key) && x.type === 'text' ? 230 : x.type === 'textarea' ? 220 : x.type === 'money' ? 118 : x.type === 'number' || x.type === 'percent' ? 92 : x.type === 'bool' ? 76 : ['date', 'select', 'month'].includes(x.type) ? 146 : 130);
  const tools = (i: number, r: Doc) => <span className="flex"><button type="button" className="btn btn-ghost btn-icon btn-sm" title="Copy row" aria-label={`Copy row ${i + 1}`} onClick={() => onChange([...rows.slice(0, i + 1), { ...r, id: rowId() }, ...rows.slice(i + 1)])}><Copy size={15} /></button><button type="button" className="btn btn-ghost btn-icon btn-sm hover:text-bad" title="Remove row" aria-label={`Remove row ${i + 1}`} onClick={() => onChange(rows.filter((_, n) => n !== i))}><Trash2 size={15} /></button></span>;
  return (
    <div>
      {rows.length > 0 && (wide ? (
        <div className="scroll-x rounded-lg border">
          <table className="cell w-full border-collapse"><thead><tr className="border-b bg-sunken"><th className="th w-9 px-2 py-2">#</th>{cols.map((x) => <th key={x.key} scope="col" className={cx('th px-1.5 py-2', isNum(x) && '!text-right')} style={{ minWidth: width(x) }}>{x.label}{x.required && <span className="text-bad"> *</span>}</th>)}{!fixed && <th className="w-20"><span className="sr-only">Row actions</span></th>}</tr></thead>
            <tbody>{view.map((r, n) => { const i = pg * PAGE + n; return <tr key={r.id ?? i} className="border-b last:border-0"><td className="num px-2 py-2.5 align-top text-ink-3">{i + 1}</td>{cols.map((x) => <td key={x.key} className="px-1.5 py-1.5 align-top">{cell(x, r, i)}</td>)}{!fixed && <td className="px-1 py-1.5 align-top">{tools(i, r)}</td>}</tr>; })}</tbody></table>
        </div>
      ) : (
        <ol className="space-y-3">{view.map((r, n) => { const i = pg * PAGE + n; return <li key={r.id ?? i} className="rounded-lg border p-3"><div className="mb-2 flex items-center justify-between"><span className="font-bold">{fixed ? textOf(cols[0], r[cols[0].key]) : `Row ${i + 1}`}</span>{!fixed && tools(i, r)}</div><div className="grid grid-cols-2 gap-3">{cols.slice(fixed ? 1 : 0).map((x) => <div key={x.key} className={['number', 'money', 'percent', 'bool', 'date'].includes(x.type) ? '' : 'col-span-2'}><span className="mb-1 block text-[13px] font-semibold text-ink-2">{x.label}{x.required && <span className="text-bad"> *</span>}</span>{cell(x, r, i)}</div>)}</div></li>; })}</ol>
      ))}
      {error && <p className="mt-1.5 text-[13px] font-medium text-bad">{error}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {!fixed && <Button size="sm" onClick={() => add()}><Plus size={15} />Add row</Button>}
        {canPaste && <Button size="sm" kind="ghost" onClick={() => setPaste(true)}><ClipboardPaste size={15} />Import from Excel / CSV</Button>}
        {fixed && !rows.length && <span className="text-ink-2">No rows.</span>}
        {last > 0 && <span className="ml-auto flex items-center gap-2"><Button size="sm" disabled={pg === 0} onClick={() => setPage(pg - 1)}>Previous</Button><span className="num">Rows {pg * PAGE + 1}–{Math.min(rows.length, (pg + 1) * PAGE)} of {fmtNum(rows.length)}</span><Button size="sm" disabled={pg === last} onClick={() => setPage(pg + 1)}>Next</Button></span>}
      </div>
      {paste && <ImportDialog f={f} cols={cols} onClose={() => setPaste(false)} onRows={(r, replace) => { onChange([...(replace ? [] : rows), ...r].slice(0, 2000)); setPaste(false); setPage(0); }} has={rows.length > 0} />}
    </div>
  );
}
const ALIAS: Record<string, string[]> = { itemNo: ['sl', 'slno', 'srno', 'sno', 'no', 'itemno', 'item'], description: ['particulars', 'description', 'descriptionofwork', 'itemdescription', 'work'], unit: ['uom', 'units', 'unit'], qty: ['quantity', 'qty'], rate: ['rate', 'unitrate', 'price'], spec: ['specification', 'spec'] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');
function ImportDialog({ f, cols, onClose, onRows, has }: { f: Field; cols: Field[]; onClose: () => void; onRows: (r: Doc[], replace: boolean) => void; has: boolean }) {
  const [text, setText] = useState(''), [replace, setReplace] = useState(false), use = cols.filter((x) => !x.readOnly && !['ref', 'refs', 'line', 'files'].includes(x.type));
  const out = useMemo(() => {
    const g = parseCsv(text); if (!g.length) return null;
    const match = (h: string) => use.find((c) => [norm(c.label), norm(c.key), ...(ALIAS[c.key] ?? [])].includes(norm(h)));
    let hi = -1, map: (Field | undefined)[] = []; for (let i = 0; i < Math.min(15, g.length); i++) { const seen = new Set<string>(), m = g[i].map((h) => { const c = match(h); if (!c || seen.has(c.key)) return undefined; seen.add(c.key); return c; }); if (m.filter(Boolean).length >= 2) { hi = i; map = m; break; } }
    if (hi < 0) return { rows: [], map: [], bad: ['No header row was found. The first row must name the columns, for example Description, Unit, Qty.'] };
    const bad: string[] = [], rows: Doc[] = [];
    g.slice(hi + 1).forEach((cells, n) => {
      const r: Doc = { ...defaultsFor(cols), id: rowId() }; let any = false;
      map.forEach((c, i) => { const v = cells[i]; if (!c || !v) return; any = true; if (isNum(c)) { const x = toNumber(v.replace('%', '')); if (x === null || Number.isNaN(x)) bad.push(`Row ${n + 1}: “${v}” is not a number for ${c.label}`); else r[c.key] = x; } else if (c.type === 'date') r[c.key] = toDate(v); else if (c.type === 'bool') r[c.key] = /^(y|yes|true|1)$/i.test(v); else r[c.key] = v; });
      if (any) rows.push(r);
    });
    return { rows, map: map.filter(Boolean) as Field[], bad };
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const template = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\uFEFF' + use.map((x) => x.label).join(',') + '\n'], { type: 'text/csv' })); a.download = `${f.label} template.csv`; a.click(); };
  return (
    <Dialog wide title={`Import ${f.label.toLowerCase()}`} onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!out?.rows.length || out.bad.length > 0} onClick={() => onRows(out!.rows, replace)}>Add {out?.rows.length || ''} rows</Button></>}>
      <p className="text-ink-2">Copy the cells in Excel including the header row and paste them here, or choose a CSV file. <button type="button" className="link" onClick={template}>Download a template</button></p>
      <textarea className="input mt-3 font-mono text-[13px]" rows={7} aria-label="Pasted rows" placeholder={use.slice(0, 6).map((x) => x.label).join('\t')} value={text} onChange={(e) => setText(e.target.value)} />
      <input type="file" accept=".csv,.txt,.tsv,text/csv" aria-label="CSV file" className="mt-3 block w-full text-[13px]" onChange={async (e) => { const x = e.target.files?.[0]; if (x) setText(await x.text()); }} />
      {has && <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Replace the rows already entered</label>}
      {out && (out.bad.length ? <ul className="mt-3 rounded-lg bg-bad-soft p-3 text-bad">{out.bad.slice(0, 6).map((b) => <li key={b}>{b}</li>)}</ul> : <div className="mt-4"><p className="mb-1.5 font-semibold">{out.rows.length} rows found. First rows:</p><div className="scroll-x rounded-lg border"><table className="w-full"><thead><tr className="border-b">{out.map.map((c) => <th key={c.key} className="th px-3 py-1.5">{c.label}</th>)}</tr></thead><tbody>{out.rows.slice(0, 4).map((r) => <tr key={r.id} className="border-b last:border-0">{out.map.map((c) => <td key={c.key} className="max-w-60 truncate px-3 py-1.5">{textOf(c, r[c.key])}</td>)}</tr>)}</tbody></table></div></div>)}
    </Dialog>
  );
}

/** Label, control, help and error of one field. */
export function FormField({ f, value, doc, onChange, errors, path = f.key }: { f: Field; value: any; doc: Doc; onChange: (v: any, c?: Choice) => void; errors: Errors; path?: string }) {
  const id = useId(), e = errors[path], group = ['table', 'files', 'multi', 'refs'].includes(f.type);
  return (
    <div className={cx('min-w-0', ['table', 'textarea', 'files', 'multi'].includes(f.type) && 'sm:col-span-2')} data-error={e ? true : undefined}>
      {group ? <span className="mb-1 block font-semibold">{f.label}{(f.required || !!f.minRows) && <span className="text-bad"> *</span>}</span> : <label htmlFor={id} className="mb-1 block font-semibold">{f.label}{f.required && <span className="text-bad" aria-hidden> *</span>}</label>}
      <FieldInput f={f} value={value} doc={doc} onChange={onChange} error={e} errors={errors} path={path} id={id} describedBy={e || f.help ? `${id}-d` : undefined} />
      {(e || f.help) && f.type !== 'table' && <p id={`${id}-d`} className={cx('mt-1 text-[13px]', e ? 'font-medium text-bad' : 'text-ink-2')}>{e ?? f.help}</p>}
      {f.type === 'table' && f.help && <p className="mt-1.5 text-[13px] text-ink-2">{f.help}</p>}
    </div>
  );
}
