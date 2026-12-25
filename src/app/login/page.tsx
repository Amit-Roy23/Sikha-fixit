import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { currentUser } from '@/server/auth';
import { hasDb } from '@/server/db';
import { LoginForm } from './form';

export const metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';
export default async function Login() { if (!hasDb()) redirect('/setup'); if (await currentUser()) redirect('/dashboard'); return <Suspense><LoginForm /></Suspense>; }
