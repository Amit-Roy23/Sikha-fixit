import { MongoClient, ObjectId, type ClientSession, type Collection, type Db } from 'mongodb';
import { ENTITY_LIST } from '@/config';
import { AppError } from './errors';

export type Rec = { _id: string; [k: string]: any };
export const newId = () => new ObjectId().toHexString();

const g = globalThis as unknown as { _mongo?: Promise<MongoClient>; _indexed?: Promise<void> };
/** Demo mode is on until DEMO_MODE=off. It uses a separate `…_demo` database, so real data is never open to demo logins. */
export const DEMO = process.env.DEMO_MODE?.trim().toLowerCase() !== 'off';
export const hasDb = () => !!process.env.MONGODB_URI;

async function client(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new AppError(503, 'The database is not connected yet. Add MONGODB_URI in the Vercel project settings and redeploy.');
  g._mongo ??= new MongoClient(uri, { maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 60_000, serverSelectionTimeoutMS: 8_000, ignoreUndefined: true }).connect();
  try { return await g._mongo; } catch (e) {
    g._mongo = undefined; // let the next request retry
    console.error('MongoDB connection failed', e);
    throw new AppError(503, 'Could not reach MongoDB. Check MONGODB_URI and that Atlas Network Access allows connections from Vercel (0.0.0.0/0).');
  }
}
export async function getDb(): Promise<Db> {
  const c = await client();
  // The database name in the URI wins, then MONGODB_DB, then a clear default (never Atlas' "test").
  const fromUri = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(process.env.MONGODB_URI!)?.[1];
  const db = c.db((process.env.MONGODB_DB || (fromUri ? decodeURIComponent(fromUri) : 'shikha_fixit')) + (DEMO ? '_demo' : ''));
  g._indexed ??= ensureIndexes(db).catch((e) => { g._indexed = undefined; throw e; });
  await g._indexed;
  return db;
}
export const col = (db: Db, name: string): Collection<Rec> => db.collection<Rec>(name);

const INDEX_VERSION = 3;
async function ensureIndexes(db: Db) {
  const meta = await col(db, 'settings').findOne({ _id: 'indexes' });
  if (meta?.version === INDEX_VERSION) return;
  const active = (extra: object = {}) => ({ unique: true, partialFilterExpression: { active: true }, ...extra });
  const jobs: Promise<unknown>[] = [];
  for (const e of ENTITY_LIST) {
    const c = col(db, e.key);
    jobs.push(c.createIndex({ no: 1 }, { unique: true }), c.createIndex({ createdAt: -1 }), c.createIndex({ status: 1 }), c.createIndex({ reqId: 1 }, { unique: true, partialFilterExpression: { reqId: { $type: 'string' } } }));
    for (const f of e.fields) if (f.type === 'ref' && ['project', 'client', 'employee', 'vendor', 'technician', 'store', 'workOrder', 'subcontract', 'tender', 'amc'].includes(f.key)) jobs.push(c.createIndex({ [f.key]: 1 }));
    if (e.approval) jobs.push(c.createIndex({ pendingWith: 1 }));
  }
  jobs.push(
    col(db, 'users').createIndex({ email: 1 }, { unique: true }),
    col(db, 'dprs').createIndex({ project: 1, date: 1 }, active()),
    col(db, 'attendance').createIndex({ employee: 1, date: 1 }, { unique: true }),
    col(db, 'payrolls').createIndex({ month: 1 }, active()),
    col(db, 'payslips').createIndex({ month: 1, employee: 1 }, { unique: true }),
    col(db, 'stockBalances').createIndex({ store: 1, item: 1 }, { unique: true }),
    col(db, 'stockLedger').createIndex({ item: 1, store: 1, at: 1 }), col(db, 'stockLedger').createIndex({ entity: 1, docId: 1 }),
    col(db, 'journal').createIndex({ date: 1 }), col(db, 'journal').createIndex({ entity: 1, docId: 1 }), col(db, 'journal').createIndex({ project: 1 }), col(db, 'journal').createIndex({ 'lines.party': 1 }),
    col(db, 'notifications').createIndex({ user: 1, at: -1 }), col(db, 'notifications').createIndex({ user: 1, dedupe: 1 }, { unique: true, partialFilterExpression: { dedupe: { $type: 'string' } } }),
    col(db, 'audit').createIndex({ at: -1 }), col(db, 'audit').createIndex({ docId: 1 }),
    col(db, 'communications').createIndex({ relatedId: 1 }),
    col(db, 'fileChunks').createIndex({ file: 1, n: 1 }, { unique: true }),
    col(db, 'bankLines').createIndex({ date: 1 }),
    db.collection('loginAttempts').createIndex({ at: 1 }, { expireAfterSeconds: 900 }),
  );
  await Promise.all(jobs);
  await col(db, 'settings').updateOne({ _id: 'indexes' }, { $set: { version: INDEX_VERSION } }, { upsert: true });
}

/** Runs `fn` atomically. Every multi-record posting (stock, ledger, billing) goes through here. */
export async function withTx<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = (await client()).startSession();
  try {
    return await session.withTransaction(() => fn(session), { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 20_000 });
  } finally { await session.endSession(); }
}
