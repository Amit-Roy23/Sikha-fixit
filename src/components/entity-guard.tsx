'use client';
import Link from 'next/link';
import { getEntity } from '@/config';
import { useApp } from './app-context';
import { Empty } from './ui';

export function useEntity(key: string, verb: 'view' | 'create' | 'edit') { const app = useApp(), e = getEntity(key); return e && app.can(key, verb) ? e : null; }
export const NoAccess = () => <div className="card"><Empty title="This page is not available to your role" action={<Link className="btn" href="/dashboard">Go to dashboard</Link>}>Ask your administrator if you need access.</Empty></div>;
