import { randomBytes } from 'node:crypto';
import { DEFAULT_SETTINGS } from '@/config/defaults';
import { ROLES, type Role } from '@/config/roles';
import { signIn } from './auth';
import { loadSettings, SYSTEM, type Ctx } from './ctx';
import { col, DEMO, getDb } from './db';
import { create } from './engine';
import { AppError, assert } from './errors';
import { runSeed, SEED_STAGES } from './seed';

const STALE = 6 * 60e3, mail = (role: string) => `${role === 'super_admin' ? 'admin' : role}@demo.shikhafixit.com`;

/** Loads the sample data one stage per call. Safe when several visitors open the demo at the same time. */
export async function prepareDemo(): Promise<{ done: number; total: number }> {
  assert(DEMO, 'The demo is switched off.', 403);
  const db = await getDb(), s = col(db, 'settings'), total = SEED_STAGES;
  assert(db.databaseName.endsWith('_demo'), 'The demo needs its own database.', 500);
  await s.updateOne({ _id: 'setup' }, { $setOnInsert: { at: new Date().toISOString(), demo: 0, busyAt: 0, failed: false } }, { upsert: true });
  const st = (await s.findOne({ _id: 'setup' }))!, n = st.demo as number, now = Date.now();
  if (n >= total) return { done: total, total };
  const restart = st.failed || (st.busyAt > 0 && st.busyAt < now - STALE);
  if (st.busyAt > 0 && !restart) return { done: n, total };
  const claim = await s.updateOne({ _id: 'setup', demo: n, busyAt: st.busyAt, failed: st.failed }, { $set: { busyAt: now, failed: false } });
  if (!claim.modifiedCount) return { done: n, total };
  const mine = { _id: 'setup', busyAt: now };
  try {
    let stage = n;
    if (restart) {
      // A stage stopped half-way: empty the demo database and start again.
      for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) await col(db, c.name).deleteMany(c.name === 'settings' ? { _id: { $nin: ['setup', 'auth', 'indexes'] } } : {});
      await s.updateOne(mine, { $set: { demo: 0 } }); stage = 0;
    }
    await s.updateOne({ _id: 'main' }, { $setOnInsert: { ...DEFAULT_SETTINGS } }, { upsert: true });
    // Nobody types these passwords: the demo signs in by role.
    const ctx: Ctx = { db, user: SYSTEM, settings: await loadSettings(db) }, password = randomBytes(18).toString('base64url');
    if (stage === 0) for (const [name, role] of [['Demo Admin', 'super_admin'], ['Demo Auditor', 'auditor']]) await create(ctx, 'users', { name, email: mail(role), role, password });
    await runSeed(ctx, stage, password);
    await s.updateOne(mine, { $set: { demo: stage + 1, busyAt: 0 } });
    return { done: stage + 1, total };
  } catch (e) {
    console.error('Demo data', e); await s.updateOne(mine, { $set: { failed: true, busyAt: 0 } }).catch(() => {});
    throw new AppError(500, 'The sample data could not be loaded. Please try again.');
  }
}
export async function demoLogin(role: string) {
  assert(DEMO, 'The demo is switched off.', 403); assert(Object.hasOwn(ROLES, role), 'Unknown role');
  const users = col(await getDb(), 'users'), find = { role: role as Role };
  // A visitor may have deactivated a demo login, so it is switched on again here.
  const u = (await users.findOne({ ...find, email: mail(role) })) ?? (await users.findOne({ ...find, status: 'Active' })); assert(u, 'The sample data is not ready yet.', 409);
  if (u!.status !== 'Active') await users.updateOne({ _id: u!._id }, { $set: { status: 'Active' } });
  await signIn(u!);
}
