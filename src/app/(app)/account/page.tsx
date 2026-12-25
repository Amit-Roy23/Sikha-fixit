'use client';
import { useState } from 'react';
import { useApp } from '@/components/app-context';
import { Password } from '@/components/fields';
import { Button, Card, ErrorNote, PageHead } from '@/components/ui';
import { roleLabel } from '@/config/roles';
import { api, type ApiError } from '@/lib/api';

export default function Account() {
  const { me, toast } = useApp(), [v, set] = useState({ current: '', next: '', again: '' }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) { e.preventDefault(); if (v.next.length < 8) return setErr('The new password needs at least 8 characters.'); if (v.next !== v.again) return setErr('The two new passwords are not the same.'); setBusy(true); setErr(''); try { toast((await api('auth/password', { current: v.current, next: v.next })).message); set({ current: '', next: '', again: '' }); } catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); } }
  return <><PageHead title="Your account" sub={`${me.name}, ${roleLabel(me.role)}, ${me.email}`} /><Card title="Change password" className="max-w-lg"><form onSubmit={save} className="space-y-4">{err && <ErrorNote error={err} />}{([['current', 'Current password', 'current-password'], ['next', 'New password', 'new-password'], ['again', 'New password again', 'new-password']] as const).map(([k, l, a]) => <label key={k} className="block"><span className="mb-1 block font-semibold">{l}</span><Password value={v[k]} auto={a} onChange={(x) => set({ ...v, [k]: x })} /></label>)}<Button type="submit" kind="primary" busy={busy}>Change password</Button><p className="text-[13px] text-ink-2">Your other devices are signed out when the password changes.</p></form></Card></>;
}
