import type { ClientSession, Db } from 'mongodb';
import type { Role } from '@/config/roles';
import { DEFAULT_SETTINGS, type Settings } from '@/config/defaults';
import { col, getDb, type Rec } from './db';

export interface SessionUser { id: string; name: string; email: string; role: Role; employee?: string | null; client?: string | null; properties: string[]; projects: string[] }
export interface Ctx {
  user: SessionUser; db: Db; settings: Settings; session?: ClientSession;
  scope?: { projects?: Promise<string[]>; stores?: Promise<string[]> };
}
export const SYSTEM: SessionUser = { id: 'system', name: 'System', email: '', role: 'super_admin', properties: [], projects: [] };

export async function loadSettings(db: Db): Promise<Settings> {
  const s = await col(db, 'settings').findOne({ _id: 'main' });
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!s) return d;
  return {
    ...d, company: { ...d.company, ...s.company }, sla: { ...d.sla, ...s.sla }, maintenance: { ...d.maintenance, ...s.maintenance },
    payroll: { ...d.payroll, ...s.payroll }, holidays: s.holidays ?? d.holidays, masters: { ...d.masters, ...s.masters }, permissions: s.permissions ?? {},
  };
}
export async function systemCtx(): Promise<Ctx> { const db = await getDb(); return { db, user: SYSTEM, settings: await loadSettings(db) }; }
export const c = (ctx: Ctx, name: string) => col(ctx.db, name);
export const S = (ctx: Ctx) => ({ session: ctx.session });
export type { Rec };
