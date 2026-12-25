import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentUser } from '@/server/auth';
import { col, DEMO, getDb, hasDb } from '@/server/db';
import { SEED_STAGES } from '@/server/seed';
import { DemoLogin } from './demo';
import { LoginForm } from './form';

export const metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';
export default async function Login() {
  if (!hasDb()) redirect('/setup');
  if (DEMO) {
    const st = await getDb().then((db) => col(db, 'settings').findOne({ _id: 'setup' })).catch(() => false as const);
    if (st === false) redirect('/setup'); // explains how to fix the connection
    return <DemoLogin ready={(st?.demo ?? 0) >= SEED_STAGES} />;
  }
  if (await currentUser()) redirect('/dashboard');
  return <Suspense><LoginForm /></Suspense>;
}
