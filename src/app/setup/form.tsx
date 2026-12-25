'use client';
import { useState } from 'react';
import { Password } from '@/components/fields';
import { Button, ErrorNote, Meter } from '@/components/ui';
import { api, type ApiError } from '@/lib/api';

export function SetupForm({ needsKey }: { needsKey: boolean }) {
  const [v, set] = useState({ name: '', email: '', phone: '', password: '', setupKey: '', demo: false, demoPassword: '' }), [err, setErr] = useState<Record<string, string>>({}), [fail, setFail] = useState(''), [step, setStep] = useState<{ n: number; of: number; text: string } | null>(null), [done, setDone] = useState(false);
  const f = (k: 'name' | 'email' | 'phone' | 'setupKey', label: string, type = 'text', opt = false) => <label className="block"><span className="mb-1 block font-semibold">{label}{opt && <span className="font-normal text-ink-2"> (optional)</span>}</span><input className="input" type={type} aria-invalid={!!err[k]} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />{err[k] && <span className="mt-1 block text-[13px] font-medium text-bad">{err[k]}</span>}</label>;
  async function demo(from: number, of: number) {
    for (let i = from; i < of; i++) { setStep({ n: i, of, text: ['People and logins', 'Leads, estimate and quotation', 'Project plan and site progress', 'Purchase and stock', 'Subcontract, quality and equipment', 'AMC, service and complaints'][i] }); try { await api('setup', { step: 'demo', stage: i, password: v.demoPassword }); } catch (x) { setFail(`Your account is ready, but the sample data stopped at “${i + 1} of ${of}”: ${(x as ApiError).message}`); setStep(null); setDone(true); return; } }
    location.href = '/dashboard';
  }
  async function go(e: React.FormEvent) {
    e.preventDefault(); const er: Record<string, string> = {}; if (!v.name.trim()) er.name = 'Enter your name'; if (!/^\S+@\S+\.\S+$/.test(v.email)) er.email = 'Enter a valid email address'; if (v.password.length < 8) er.password = 'At least 8 characters'; if (v.demo && v.demoPassword.length < 8) er.demoPassword = 'At least 8 characters'; setErr(er); setFail(''); if (Object.keys(er).length) return;
    setStep({ n: 0, of: 1, text: 'Creating your account' });
    try { const r = await api('setup', { step: 'admin', ...v, demoPassword: undefined }); if (r.stages) await demo(0, r.stages); else location.href = '/dashboard'; } catch (x) { setFail((x as ApiError).message); setErr((x as ApiError).fields ?? {}); setStep(null); }
  }
  if (step) return <div role="status"><h1 className="text-[26px] font-bold">Setting up</h1><p className="mt-2 mb-5 text-ink-2">{step.text}. Keep this page open.</p><Meter value={(step.n / step.of) * 100} tone="var(--brand)" /></div>;
  if (done) return <div><ErrorNote error={fail} /><a className="btn btn-primary mt-5" href="/dashboard">Go to dashboard</a></div>;
  return (
    <>
      <h1 className="text-[26px] font-bold tracking-[-.01em]">Create the first account</h1><p className="mt-1 text-ink-2">This person becomes the Super Admin and can add everyone else.</p>
      <form onSubmit={go} noValidate className="mt-6 space-y-4">
        {fail && <ErrorNote error={fail} />}{needsKey && f('setupKey', 'Setup key', 'password')}{f('name', 'Full name')}{f('email', 'Email', 'email')}{f('phone', 'Phone', 'tel', true)}
        <label className="block"><span className="mb-1 block font-semibold">Password</span><Password value={v.password} onChange={(x) => set({ ...v, password: x })} a={{ 'aria-invalid': !!err.password }} /><span className={err.password ? 'mt-1 block text-[13px] font-medium text-bad' : 'mt-1 block text-[13px] text-ink-2'}>At least 8 characters</span></label>
        <div className="rounded-lg border p-4"><label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5 size-[18px] accent-[var(--brand)]" checked={v.demo} onChange={(e) => set({ ...v, demo: e.target.checked })} /><span><b>Add sample data to try the system</b><span className="block text-ink-2">Adds example clients, a project, stock, an AMC and a login for each role. Leave this off for real use: records are kept for audit and cannot be deleted one by one.</span></span></label>
          {v.demo && <label className="mt-3 block"><span className="mb-1 block font-semibold">Password for the sample logins</span><Password value={v.demoPassword} onChange={(x) => set({ ...v, demoPassword: x })} a={{ 'aria-invalid': !!err.demoPassword }} />{err.demoPassword && <span className="mt-1 block text-[13px] font-medium text-bad">{err.demoPassword}</span>}</label>}</div>
        <Button type="submit" kind="primary" className="!min-h-11 w-full">Create account</Button>
      </form>
    </>
  );
}
