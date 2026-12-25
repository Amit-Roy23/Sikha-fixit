import { route, json } from '@/server/http';
import { col, DEMO, getDb, hasDb, withTx } from '@/server/db';
import { loadSettings, SYSTEM } from '@/server/ctx';
import { AppError } from '@/server/errors';
import { getCtx, signIn } from '@/server/auth';
import { create } from '@/server/engine';
import { SEED_STAGES, runSeed } from '@/server/seed';
import { DEFAULT_SETTINGS } from '@/config/defaults';

export const maxDuration = 300;
export const GET = route(async () => (hasDb() ? { db: true, needed: !DEMO && !(await col(await getDb(), 'settings').findOne({ _id: 'setup' })) } : { db: false, needed: false }));

export const POST = route(async (req) => {
  const b = await json(req);
  if (DEMO) throw new AppError(403, 'Setup is not available in demo mode.');
  if (b.step === 'admin') {
    const db = await getDb();
    if (process.env.SETUP_KEY && b.setupKey !== process.env.SETUP_KEY) throw new AppError(403, 'The setup key is not correct.', { setupKey: 'Not correct' });
    try { await col(db, 'settings').insertOne({ _id: 'setup', at: new Date().toISOString(), demo: b.demo === true ? 0 : -1 }); } catch (e: any) { if (e.code === 11000) throw new AppError(409, 'Setup is already complete. Please sign in.'); throw e; }
    try {
      await col(db, 'settings').updateOne({ _id: 'main' }, { $setOnInsert: { ...DEFAULT_SETTINGS } }, { upsert: true });
      const u = await create({ db, user: SYSTEM, settings: await loadSettings(db) }, 'users', { name: b.name, email: b.email, phone: b.phone || null, password: b.password, role: 'super_admin' });
      await signIn(u);
    } catch (e) { await col(db, 'settings').deleteOne({ _id: 'setup' }); throw e; }
    return { stages: b.demo === true ? SEED_STAGES : 0 };
  }
  if (b.step === 'demo') {
    const ctx = await getCtx(); if (ctx.user.role !== 'super_admin') throw new AppError(403, 'Not allowed');
    const n = Number(b.stage), lock = await col(ctx.db, 'settings').updateOne({ _id: 'setup', demo: n }, { $set: { demo: n + 1 } });
    if (!lock.modifiedCount) throw new AppError(409, 'This sample data step was already loaded.');
    try { return { message: await runSeed(ctx, n, String(b.password ?? '')) }; } catch (e) { console.error('Sample data', e); throw e; }
  }
  throw new AppError(400, 'Unknown step');
});
void withTx;
