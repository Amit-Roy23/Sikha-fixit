'use client';
import { useSyncExternalStore } from 'react';
import { api, ApiError, uid } from './api';

/** Work captured without a connection. Every item carries a request id, so a repeat never creates a duplicate. */
export interface Queued { id: string; user: string; path: string; body: any; label: string; at: string; error?: string; doc?: { entity: string; id: string; action?: string } }

const open = () => new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('shikha-fixit', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('queue', { keyPath: 'id' }); r.result.createObjectStore('blobs'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run<T>(store: 'queue' | 'blobs', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const t = db.transaction(store, mode), r = f(t.objectStore(store)); t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); }); } finally { db.close(); }
}
let items: Queued[] = [], syncing = false, me = '';
const subs = new Set<() => void>(), EMPTY: Queued[] = [];
const emit = () => subs.forEach((f) => f());
async function refresh() { items = (await run<Queued[]>('queue', 'readonly', (s) => s.getAll())).filter((x) => x.user === me).sort((a, b) => a.at.localeCompare(b.at)); emit(); }
export const useQueue = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => items, () => EMPTY);

export async function putBlob(b: Blob) { const id = `local:${uid()}`; await run('blobs', 'readwrite', (s) => s.put(b, id)); return id; }

export async function upload(file: Blob, name: string): Promise<{ id: string; name: string; type: string; size: number }> {
  const f = await api('files', { name, type: file.type, size: file.size });
  for (let n = 0; n * f.chunk < file.size; n++) {
    const r = await fetch(`/api/files/${f.id}?n=${n}`, { method: 'PUT', body: file.slice(n * f.chunk, (n + 1) * f.chunk) }).catch(() => { throw new ApiError('The connection dropped during the upload.', 0); });
    if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error ?? 'Upload failed', r.status);
  }
  return { id: f.id, name: f.name, type: f.type, size: f.size };
}
/** Uploads photos saved on the device and swaps in their server ids. */
async function flushFiles(v: any): Promise<any> {
  if (Array.isArray(v)) { const out = []; for (const x of v) out.push(await flushFiles(x)); return out; }
  if (!v || typeof v !== 'object') return v;
  if (typeof v.id === 'string' && v.id.startsWith('local:')) { const b = await run<Blob | undefined>('blobs', 'readonly', (s) => s.get(v.id)); if (!b) throw new ApiError(`The photo ${v.name} is no longer on this device.`, 410); const f = await upload(b, v.name); return { ...v, ...f }; }
  const out: any = {}; for (const [k, x] of Object.entries(v)) out[k] = await flushFiles(x); return out;
}
const localIds = (v: any): string[] => (Array.isArray(v) ? v.flatMap(localIds) : v && typeof v === 'object' ? (typeof v.id === 'string' && v.id.startsWith('local:') ? [v.id] : Object.values(v).flatMap(localIds)) : []);

export async function enqueue(q: Pick<Queued, 'path' | 'body' | 'label' | 'doc'>) {
  await run('queue', 'readwrite', (s) => s.put({ ...q, id: uid(), user: me, at: new Date().toISOString() })); await refresh();
}
export async function discard(id: string) {
  const x = items.find((i) => i.id === id); await run('queue', 'readwrite', (s) => s.delete(id)); for (const b of localIds(x?.body)) await run('blobs', 'readwrite', (s) => s.delete(b)); await refresh();
}
/** Sends now, or keeps the work on the device when there is no connection. */
export async function send(path: string, body: any, off?: { label: string; doc?: Queued['doc'] }): Promise<{ queued: true } | any> {
  const queue = async () => { const { version: _v, ...b } = body; await enqueue({ path, body: b, label: off!.label, doc: off!.doc }); return { queued: true }; };
  // Earlier work on the same record must go first.
  if (off && (!navigator.onLine || (off.doc && items.some((i) => i.doc?.id === off.doc!.id)))) { const r = await queue(); void sync(); return r; }
  try { return await api(path, localIds(body).length ? await flushFiles(body) : body); } catch (e) { if (off && e instanceof ApiError && e.status === 0) return queue(); throw e; }
}
export async function sync(onSent?: (n: number) => void) {
  if (syncing || !navigator.onLine || !me) return; syncing = true; let sent = 0;
  const work = async () => {
    await refresh(); const blocked = new Set<string>();
    for (const q of [...items]) {
      if (q.error || (q.doc && blocked.has(q.doc.id))) { if (q.doc) blocked.add(q.doc.id); continue; }
      try { await api(q.path, await flushFiles(q.body)); await discard(q.id); sent++; } catch (e) {
        const x = e as ApiError; if (!(x instanceof ApiError) || x.status === 0 || x.status === 401 || x.status === 429 || x.status >= 500) break;
        await run('queue', 'readwrite', (s) => s.put({ ...q, error: x.message })); if (q.doc) blocked.add(q.doc.id);
      }
    }
    await refresh();
  };
  try { if (navigator.locks) await navigator.locks.request('shikha-sync', { ifAvailable: true }, async (l) => { if (l) await work(); }); else await work(); } catch { /* storage is unavailable; the next run tries again */ } finally { syncing = false; if (sent) onSent?.(sent); }
}
export async function retry(id: string) { const x = items.find((i) => i.id === id); if (x) await run('queue', 'readwrite', (s) => s.put({ ...x, error: undefined })); await refresh(); await sync(); }
export async function start(user: string) { me = user; try { await refresh(); } catch { /* private mode without storage */ } }

/** Removes saved pages and answers of this user from the device. */
export async function clearCaches() { if ('caches' in window) for (const k of await caches.keys()) if (k.startsWith('sf-data')) await caches.delete(k); }

export const getGeo = () => new Promise<string | null>((ok) => { if (!navigator.geolocation) return ok(null); navigator.geolocation.getCurrentPosition((p) => ok(`${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)}`), () => ok(null), { timeout: 8000, maximumAge: 60000, enableHighAccuracy: true }); });
