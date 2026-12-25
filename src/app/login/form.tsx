'use client';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Gate } from '@/components/gate';
import { Password } from '@/components/fields';
import { Button, ErrorNote } from '@/components/ui';
import { api, type ApiError } from '@/lib/api';
import { clearCaches } from '@/lib/offline';

export function LoginForm() {
  const sp = useSearchParams(), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault(); if (!email || !password) return setErr('Enter your email and password.'); setBusy(true); setErr('');
    try { await api('auth/login', { email, password }); await clearCaches().catch(() => {}); const n = sp.get('next'); location.href = n && /^\/(?![/\\])/.test(n) ? n : '/dashboard'; } catch (x) { setErr((x as ApiError).message); setBusy(false); }
  }
  return <Gate><h1 className="text-[26px] font-bold tracking-[-.01em]">Sign in</h1><p className="mt-1 text-ink-2">Use the email and password given by your administrator.</p><form onSubmit={go} noValidate className="mt-6 space-y-4">{err && <ErrorNote error={err} />}<label className="block"><span className="mb-1 block font-semibold">Email</span><input className="input !min-h-11" type="email" autoComplete="username" autoCapitalize="none" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label><label className="block"><span className="mb-1 block font-semibold">Password</span><Password value={password} onChange={setPassword} auto="current-password" /></label><Button type="submit" kind="primary" className="!min-h-11 w-full" busy={busy}>Sign in</Button></form><p className="mt-5 text-ink-2">Forgot your password? Ask your administrator to set a new one.</p></Gate>;
}
