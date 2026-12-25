import type { Doc, Field } from '@/config/types';

export type Errors = Record<string, string>;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const empty = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

let seq = 0;
export const rowId = () => `r${Date.now().toString(36)}${(seq++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Cleans one value to its declared type. Anything unexpected becomes an error, never an object passed through. */
function clean(f: Field, v: any, path: string, errors: Errors, opts: Opts): any {
  if (empty(v)) return f.type === 'bool' ? false : f.type === 'table' || f.type === 'refs' || f.type === 'multi' || f.type === 'files' ? [] : null;
  const bad = (m: string) => { errors[path] = m; return null; };
  switch (f.type) {
    case 'number': case 'money': case 'percent': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''));
      if (!Number.isFinite(n) || Math.abs(n) > 1e13) return bad(`${f.label} must be a number`);
      if (f.min !== undefined && n < f.min) return bad(`${f.label} must be at least ${f.min}`);
      const max = f.max ?? (f.type === 'percent' ? 100 : undefined);
      if (max !== undefined && n > max) return bad(`${f.label} must be at most ${max}`);
      if (f.type === 'percent' && n < 0) return bad(`${f.label} cannot be negative`);
      const p = f.type === 'money' ? 100 : 1000;
      return Math.round((n + Number.EPSILON) * p) / p;
    }
    case 'bool': return v === true || v === 'true';
    case 'date': return typeof v === 'string' && isDate(v) ? v : bad(`${f.label} is not a valid date`);
    case 'month': return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : bad(`${f.label} is not a valid month`);
    case 'time': return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : bad(`${f.label} is not a valid time`);
    case 'datetime': { const t = Date.parse(String(v)); return Number.isNaN(t) ? bad(`${f.label} is not a valid date and time`) : new Date(t).toISOString(); }
    case 'table': {
      if (!Array.isArray(v)) return bad(`${f.label} is invalid`);
      if (v.length > 2000) return bad(`${f.label} has too many rows`);
      return v.map((row, i) => {
        const out: Doc = { id: typeof row?.id === 'string' && row.id.length < 40 ? row.id : rowId() };
        for (const c of f.columns ?? []) {
          if (c.readOnly && !opts.system) { if (opts.keepReadOnly) out[c.key] = row?.[c.key] ?? null; continue; }
          out[c.key] = clean(c, row?.[c.key], `${path}.${i}.${c.key}`, errors, opts);
          if (c.required && empty(out[c.key]) && !errors[`${path}.${i}.${c.key}`]) errors[`${path}.${i}.${c.key}`] = `Row ${i + 1}: ${c.label} is required`;
        }
        return out;
      });
    }
    case 'refs': case 'multi': {
      if (!Array.isArray(v)) return bad(`${f.label} is invalid`);
      const out = [...new Set(v.map(String))].slice(0, 500);
      if (f.type === 'multi' && f.options && out.some((x) => !f.options!.includes(x))) return bad(`${f.label} has an invalid choice`);
      return out;
    }
    case 'files': {
      if (!Array.isArray(v)) return bad(`${f.label} is invalid`);
      return v.slice(0, 50).map((x) => ({ id: String(x?.id ?? ''), name: String(x?.name ?? 'file').slice(0, 200), type: String(x?.type ?? '').slice(0, 100), size: Number(x?.size) || 0, ...(x?.takenAt ? { takenAt: String(x.takenAt).slice(0, 40) } : {}), ...(x?.geo ? { geo: String(x.geo).slice(0, 60) } : {}) }));
    }
    case 'select': {
      const s = String(v), options = f.master ? opts.masters?.(f.master) : f.options;
      return options && !options.includes(s) ? bad(`${f.label}: “${s}” is not a valid choice`) : s;
    }
    case 'password': return String(v).length < 8 ? bad('Password must have at least 8 characters') : String(v).slice(0, 200);
    default: {
      if (typeof v === 'object') return bad(`${f.label} is invalid`);
      const s = String(v).trim();
      if (s.length > (f.type === 'textarea' ? 10000 : 500)) return bad(`${f.label} is too long`);
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return bad('Enter a valid email address');
      if (f.type === 'phone' && !/^\+?[\d\s()-]{7,18}$/.test(s)) return bad('Enter a valid phone number');
      if (f.type === 'gstin' && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(s.toUpperCase())) return bad('GSTIN must have 15 characters, e.g. 19ABCDE1234F1Z5');
      if (f.type === 'pan' && !/^[A-Z]{5}\d{4}[A-Z]$/.test(s.toUpperCase())) return bad('PAN must look like ABCDE1234F');
      return f.type === 'gstin' || f.type === 'pan' ? s.toUpperCase() : f.type === 'email' ? s.toLowerCase() : s;
    }
  }
}

interface Opts { masters?: (name: string) => string[] | undefined; system?: boolean; keepReadOnly?: boolean; partial?: boolean }

/** Validates `input` against `fields`; unknown and read-only keys are dropped. */
export function validate(fields: Field[], input: Doc, opts: Opts = {}): { value: Doc; errors: Errors } {
  const value: Doc = {}, errors: Errors = {};
  for (const f of fields) {
    if (f.readOnly && !opts.system) continue;
    if (opts.partial && !(f.key in input)) continue;
    value[f.key] = clean(f, input?.[f.key], f.key, errors, opts);
    if (f.required && empty(value[f.key]) && !errors[f.key]) errors[f.key] = `${f.label} is required`;
    if (f.minRows && (value[f.key]?.length ?? 0) < f.minRows && !errors[f.key]) errors[f.key] = `${f.label}: add at least ${f.minRows} row`;
  }
  return { value, errors };
}

export const defaultsFor = (fields: Field[]): Doc => {
  const d: Doc = {};
  for (const f of fields) {
    if (f.default !== undefined) d[f.key] = f.default;
    else if (['table', 'refs', 'multi', 'files'].includes(f.type)) d[f.key] = [];
  }
  return d;
};
