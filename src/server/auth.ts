import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import type { Role } from '@/config/roles';
import { col, getDb, hasDb, type Rec } from './db';
import { loadSettings, type Ctx, type SessionUser } from './ctx';
import { AppError } from './errors';

const COOKIE = 'sf_session', DAYS = 7;
const g = globalThis as unknown as { _secret?: Promise<Uint8Array> };
/** AUTH_SECRET when set; otherwise a random secret generated once and kept in the database. */
function secret(): Promise<Uint8Array> {
  return (g._secret ??= (async () => {
    if (process.env.AUTH_SECRET) return new TextEncoder().encode(process.env.AUTH_SECRET);
    const s = col(await getDb(), 'settings');
    await s.updateOne({ _id: 'auth' }, { $setOnInsert: { secret: randomBytes(48).toString('base64') } }, { upsert: true });
    return new TextEncoder().encode((await s.findOne({ _id: 'auth' }))!.secret);
  })().catch((e) => { g._secret = undefined; throw e; }));
}
export async function signIn(u: Rec) {
  const token = await new SignJWT({ sv: u.sessionVersion || 0 }).setProtectedHeader({ alg: 'HS256' }).setSubject(u._id).setIssuedAt().setExpirationTime(`${DAYS}d`).sign(await secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && !process.env.ALLOW_HTTP, path: '/', maxAge: DAYS * 86400 });
}
export const signOut = async () => { (await cookies()).delete(COOKIE); };

/** Reads the user from the database on every request, so deactivation and role changes apply at once. */
export async function currentUser(): Promise<SessionUser | null> {
  if (!hasDb()) return null;
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let sub: string, sv: number;
  try { const { payload } = await jwtVerify(token, await secret(), { algorithms: ['HS256'] }); sub = payload.sub!; sv = Number(payload.sv); } catch (e) { if (e instanceof AppError) throw e; return null; }
  const u = await col(await getDb(), 'users').findOne({ _id: sub, status: 'Active' });
  if (!u || (u.sessionVersion || 0) !== sv) return null;
  return { id: u._id, name: u.name, email: u.email, role: u.role as Role, employee: u.employee ?? null, client: u.client ?? null, properties: u.properties ?? [], projects: u.projects ?? [] };
}
export async function getCtx(): Promise<Ctx> {
  const user = await currentUser();
  if (!user) throw new AppError(401, 'Your session has ended. Please sign in again.');
  const db = await getDb();
  return { user, db, settings: await loadSettings(db) };
}
const DUMMY = '$2b$11$C6UzMDM.H6dfI/f/IKcEeO7ZBq0f5pQm3b1cJb7jYx0mY5tq2q9bW';
export async function login(email: string, password: string, ip: string) {
  const db = await getDb(), mail = String(email).trim().toLowerCase(), tries = db.collection('loginAttempts');
  const since = new Date(Date.now() - 15 * 60e3);
  const [byMail, byIp] = await Promise.all([tries.countDocuments({ mail, at: { $gte: since } }), tries.countDocuments({ ip, at: { $gte: since } })]);
  if (byMail >= 8 || byIp >= 40) throw new AppError(429, 'Too many failed attempts. Please wait 15 minutes and try again.');
  const u = await col(db, 'users').findOne({ email: mail });
  const ok = await bcrypt.compare(String(password), u?.password ?? DUMMY);
  if (!u || !ok || u.status !== 'Active') { await tries.insertOne({ mail, ip, at: new Date() }); throw new AppError(401, 'Email or password is incorrect.'); }
  await tries.deleteMany({ mail });
  await col(db, 'users').updateOne({ _id: u._id }, { $set: { lastLogin: new Date().toISOString() } });
  await col(db, 'audit').insertOne({ _id: randomBytes(12).toString('hex'), at: new Date().toISOString(), by: u._id, byName: u.name, role: u.role, entity: 'users', docId: u._id, no: u.no, action: 'login', summary: '', changes: [] });
  await signIn(u);
}
export async function changePassword(ctx: Ctx, current: string, next: string) {
  const users = col(ctx.db, 'users'), u = (await users.findOne({ _id: ctx.user.id }))!;
  if (!(await bcrypt.compare(String(current), u.password))) throw new AppError(422, 'Current password is incorrect.', { current: 'Current password is incorrect' });
  if (String(next).length < 8) throw new AppError(422, 'The new password needs at least 8 characters.', { next: 'At least 8 characters' });
  const sessionVersion = (u.sessionVersion || 0) + 1;
  await users.updateOne({ _id: u._id }, { $set: { password: await bcrypt.hash(String(next), 11), sessionVersion } });
  await signIn({ ...u, sessionVersion });
}
