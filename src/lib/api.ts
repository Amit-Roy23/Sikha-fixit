'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields: Record<string, string> = {}) { super(message); }
}
export const uid = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/${path}`, body === undefined ? { method: method ?? 'GET', cache: 'no-store' } : { method: method ?? 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ApiError('No connection. Check your internet and try again.', 0); }
  if (r.status === 401 && !path.startsWith('auth/') && !path.startsWith('setup')) { location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; throw new ApiError('Please sign in again.', 401); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error ?? `The server could not complete this (${r.status}). Please try again.`, r.status, j.fields);
  return j as T;
}

/** Loads a GET endpoint; keeps showing the previous data while a new address loads. */
export function useApi<T = any>(path: string | null) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: ApiError }>({ path: null });
  const [tick, setTick] = useState(0), latest = useRef(0);
  useEffect(() => {
    if (!path) return;
    const n = ++latest.current;
    api<T>(path).then((data) => { if (n === latest.current) set({ path, data }); }, (error) => { if (n === latest.current) set((s) => ({ path, data: s.path === path ? s.data : undefined, error })); });
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, error: state.path === path ? state.error : undefined, loading: !!path && state.path !== path, reload };
}
export const qs = (o: Record<string, any>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; };
