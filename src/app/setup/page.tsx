import { redirect } from 'next/navigation';
import { Gate } from '@/components/gate';
import { col, DEMO, getDb, hasDb } from '@/server/db';
import { SetupForm } from './form';

export const metadata = { title: 'Setup' };
export const dynamic = 'force-dynamic';
export default async function Setup() {
  if (!hasDb()) return <Gate><h1 className="text-[26px] font-bold">Connect the database</h1><p className="mt-2 text-ink-2">The app is running, but it has no database address yet.</p><ol className="mt-6 list-decimal space-y-3 pl-5"><li>Create a cluster in MongoDB Atlas and copy its connection string.</li><li>In Atlas, open Network Access and allow access from anywhere (0.0.0.0/0), because Vercel uses changing addresses.</li><li>In Vercel, open the project, then Settings, Environment Variables. Add <b>MONGODB_URI</b> with the connection string.</li><li>Redeploy the project and open this page again.</li></ol></Gate>;
  let done = false, fail = '';
  try { done = !!(await col(await getDb(), 'settings').findOne({ _id: 'setup' })); } catch (e) { fail = (e as Error).message; console.error('Setup', e); }
  if (done || (DEMO && !fail)) redirect('/login');
  if (fail) return <Gate><h1 className="text-[26px] font-bold">The database cannot be reached</h1><p className="mt-2 text-ink-2">MONGODB_URI is set, but the connection failed. Check these points, then reload this page:</p><ul className="mt-5 list-disc space-y-2.5 pl-5"><li>The user name and password in the connection string are correct. Special characters in the password must be URL-encoded.</li><li>Atlas Network Access allows 0.0.0.0/0.</li><li>The cluster is running and is a replica set. Every Atlas cluster is.</li></ul><p className="mt-5 text-ink-2">The exact error is in the Vercel function log.</p></Gate>;
  return <Gate><SetupForm needsKey={!!process.env.SETUP_KEY} /></Gate>;
}
