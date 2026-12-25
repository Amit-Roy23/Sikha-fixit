'use client';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bell, ChevronDown, CloudOff, CloudUpload, Fingerprint, House, KeyRound, ListTodo, LogOut, Menu as MenuIcon, Moon, Search, Sun, TicketPlus, Wrench, X, Users } from 'lucide-react';
import { CLIENT_NAV, NAV, type NavItem } from '@/config/nav';
import { roleLabel } from '@/config/roles';
import type { Doc } from '@/config/types';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { clearCaches, discard, retry, start, sync, useQueue } from '@/lib/offline';
import { recordHref, useApp } from './app-context';
import { Icon } from './icon';
import { Badge, Button, Dialog, Logo, Menu, Spinner, cx, menuItem } from './ui';

export function Shell({ children }: { children: ReactNode }) {
  const app = useApp(), path = usePathname(), sp = useSearchParams(), [open, setOpen] = useState(false), [counts, setCounts] = useState<Doc>({}), drawer = useRef<HTMLElement>(null);
  const groups = useMemo(() => (app.me.role === 'client' ? CLIENT_NAV : NAV).map((g) => ({ ...g, items: g.items.filter((i) => (i.entity ? app.can(i.entity, 'view') : app.is(...(i.roles ?? []))) && (!i.employee || !!app.me.employee)) })).filter((g) => g.items.length), [app]);
  const refresh = useCallback(() => { api('data/counts').then(setCounts).catch(() => {}); }, []);
  useEffect(() => { refresh(); setOpen(false); }, [path, refresh]);
  useEffect(() => { const t = setInterval(() => document.visibilityState === 'visible' && refresh(), 60000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => { // offline support
    const go = () => sync((n) => { app.toast(`${n} saved item(s) sent`); refresh(); });
    start(app.me.id).then(go); addEventListener('online', go); const t = setInterval(go, 45000);
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { removeEventListener('online', go); clearInterval(t); }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.me.id]);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); drawer.current?.focus(); return () => removeEventListener('keydown', k); }, [open]);
  const full = path + (sp.size ? '?' + decodeURIComponent(sp.toString()).replace(/\+/g, ' ') : '');
  const isOn = (i: NavItem) => (i.href.includes('?') ? full === i.href : path === i.href || (i.entity && path.startsWith(`/e/${i.entity}/`)) || (i.href === '/reports' && path.startsWith('/reports/') && path !== '/reports/exports') || false);
  const all = groups.flatMap((g) => g.items.map((i) => ({ g: g.key, i }))), exact = all.find((x) => x.i.href.includes('?') && isOn(x.i)), cur = exact ?? all.find((x) => !x.i.href.includes('?') && isOn(x.i));
  const nav = (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2.5 pb-6">
      {groups.map((g) => <Group key={g.key} g={g} single={app.me.role === 'client'} active={cur?.g === g.key} current={cur?.i.href} counts={counts} />)}
    </nav>
  );
  return (
    <div className="min-h-dvh lg:pl-[248px]">
      <a href="#main" className="btn btn-primary fixed top-2 left-2 z-[80] -translate-y-20 focus:translate-y-0">Skip to content</a>
      {open && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}
      <aside ref={drawer} tabIndex={-1} aria-label="Menu" className={cx('no-print fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col bg-rail text-rail-ink outline-none transition-transform lg:w-[248px] lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full max-lg:invisible')}>
        <div className="flex items-center justify-between px-5 pt-5 pb-4"><Link href="/dashboard" aria-label="Go to dashboard"><Logo className="text-[17px]" /></Link><button type="button" className="flex size-11 items-center justify-center lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X size={20} /></button></div>
        {nav}
      </aside>
      <header className="no-print sticky top-0 z-30 flex h-[60px] items-center gap-2 border-b bg-surface px-3 sm:px-6">
        <button type="button" className="btn btn-ghost btn-icon lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}><MenuIcon size={21} /></button>
        <GlobalSearch />
        <div className="ml-auto flex items-center gap-1">{app.demo && <a href="/login" className="btn btn-sm max-md:hidden">Demo: change role</a>}<QueueButton /><Bells count={counts.unread ?? 0} onRead={refresh} /><UserMenu /></div>
      </header>
      <main id="main" className="mx-auto max-w-[1440px] px-4 pt-5 pb-28 sm:px-6 lg:pb-10">{children}</main>
      <BottomNav />
    </div>
  );
}
function Group({ g, active, current, counts, single }: { g: (typeof NAV)[number]; active: boolean; current?: string; counts: Doc; single: boolean }) {
  const [open, set] = useState(active || single); useEffect(() => { if (active) set(true); }, [active]);
  const sum = g.items.some((i) => i.badge === 'approvals') ? counts.approvals : 0;
  return (
    <div className="mb-0.5">
      {!single && <button type="button" aria-expanded={open} onClick={() => set(!open)} className={cx('flex min-h-10 w-full items-center gap-3 rounded-md px-2.5 text-left font-semibold hover:bg-rail-2', active ? 'text-rail-ink' : 'text-rail-ink-2')}><Icon name={g.icon} /><span className="flex-1">{g.label}</span>{!open && sum > 0 && <Count n={sum} />}<ChevronDown size={15} className={cx('transition-transform', !open && '-rotate-90')} /></button>}
      {open && <ul className={cx('mb-1.5', !single && 'ml-[19px] border-l border-white/12 pl-3')}>{g.items.map((i) => { const on = current === i.href, n = i.badge ? counts[i.badge] : 0; return <li key={i.label}><Link ref={on ? show : undefined} href={i.href} aria-current={on ? 'page' : undefined} className={cx('flex min-h-9 items-center justify-between gap-2 rounded-md px-2.5 py-1.5', on ? 'bg-rail-2 font-semibold text-rail-ink shadow-[inset_3px_0_0_var(--mark)]' : 'text-rail-ink-2 hover:text-rail-ink')}>{i.label}{n > 0 && <Count n={n} />}</Link></li>; })}</ul>}
    </div>
  );
}
const show = (el: HTMLElement | null) => { el?.scrollIntoView({ block: 'nearest' }); };
const Count = ({ n }: { n: number }) => <span className="num rounded-full bg-mark px-1.5 text-[12px] font-bold text-[#1a0d05]">{n > 99 ? '99+' : n}</span>;

function GlobalSearch() {
  const [q, setQ] = useState(''), [rows, setRows] = useState<Doc[] | null>(null), [open, setOpen] = useState(false), router = useRouter(), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (q.trim().length < 2) { setRows(null); return; } let on = true; const t = setTimeout(() => api(`data/search?q=${encodeURIComponent(q)}`).then((r) => on && setRows(r.rows)).catch(() => on && setRows([])), 250); return () => { on = false; clearTimeout(t); }; }, [q]);
  useEffect(() => { const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); input.current?.focus(); } }; document.addEventListener('pointerdown', out); addEventListener('keydown', key); return () => { document.removeEventListener('pointerdown', out); removeEventListener('keydown', key); }; }, []);
  const pick = (r?: Doc) => { if (!r) return; setOpen(false); setQ(''); input.current?.blur(); router.push(recordHref(r.entity, r._id)); };
  return (
    <div ref={box} className="relative min-w-0 flex-1 sm:max-w-md">
      <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
      <input ref={input} type="search" value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === 'Enter') pick(rows?.[0]); if (e.key === 'Escape') { setOpen(false); input.current?.blur(); } if (e.key === 'ArrowDown') { e.preventDefault(); box.current?.querySelector<HTMLElement>('[data-hit]')?.focus(); } }} className="input pl-9" placeholder="Search number or name" aria-label="Search all records" title="Press / to search" />
      {open && q.trim().length > 1 && <div className="menu absolute top-full z-50 mt-1.5 max-h-[70dvh] w-full min-w-[min(88vw,380px)] overflow-y-auto p-1.5">{!rows ? <p className="flex items-center gap-2 p-2.5 text-ink-2"><Spinner size={15} />Searching…</p> : !rows.length ? <p className="p-2.5 text-ink-2">No record matches “{q}”.</p> : rows.map((r) => <button key={r._id} data-hit type="button" className={cx(menuItem, 'justify-between')} onClick={() => pick(r)} onKeyDown={(e) => { const d = e.key === 'ArrowDown' ? 'nextElementSibling' : e.key === 'ArrowUp' ? 'previousElementSibling' : null; if (d) { e.preventDefault(); (e.currentTarget[d] as HTMLElement)?.focus(); } }}><span className="min-w-0"><span className="block truncate">{r.title}</span><span className="text-[13px] font-normal text-ink-2">{r.label} · <span className="ref">{r.no}</span></span></span><Badge>{r.status}</Badge></button>)}</div>}
    </div>
  );
}
function Bells({ count, onRead }: { count: number; onRead: () => void }) {
  return <Menu label={`Alerts, ${count} unread`} btn="btn btn-ghost btn-icon relative" className="w-[360px] p-0" button={<><Bell size={19} />{count > 0 && <span className="num absolute top-0 right-0 rounded-full bg-mark px-1 text-[11.5px] leading-[17px] font-bold text-[#1a0d05]">{count > 99 ? '99+' : count}</span>}</>}>{(close) => <BellList close={close} onRead={onRead} />}</Menu>;
}
function BellList({ close, onRead }: { close: () => void; onRead: () => void }) {
  const { data } = useApi('data/notifications'), rows = (data?.rows ?? []).slice(0, 8);
  return <div><div className="flex items-center justify-between border-b px-4 py-2.5"><b>Alerts</b><button type="button" className="link text-[13px]" onClick={() => api('data/readNotifications', {}).then(() => { onRead(); close(); })}>Mark all read</button></div>{!data ? <p className="p-4"><Spinner /></p> : !rows.length ? <p className="p-4 text-ink-2">Nothing needs your attention.</p> : <ul>{rows.map((n: Doc) => <NoticeRow key={n._id} n={n} onOpen={() => { close(); if (!n.read) api('data/readNotifications', { id: n._id }).then(onRead).catch(() => {}); }} />)}</ul>}<Link href="/alerts" onClick={close} className="link block border-t px-4 py-2.5">See all alerts</Link></div>;
}
export function NoticeRow({ n, onOpen }: { n: Doc; onOpen: () => void }) {
  return <li className="border-b last:border-0"><Link href={n.entity ? recordHref(n.entity, n.docId) : '/alerts'} onClick={onOpen} className="flex gap-3 px-4 py-3 hover:bg-sunken/60"><i aria-hidden className={cx('mt-1.5 size-2.5 shrink-0 rounded-full', n.read ? 'bg-line' : n.level === 'critical' ? 'bg-[var(--st-critical)]' : n.level === 'warning' ? 'bg-[var(--st-warn)]' : 'bg-[var(--s1)]')} /><span className="min-w-0"><span className={cx('block', !n.read && 'font-semibold')}>{n.title}</span>{n.body && <span className="block truncate text-ink-2">{n.body}</span>}<span className="text-[13px] text-ink-3">{fmtDateTime(n.at)}</span></span></Link></li>;
}
export function useTheme() {
  const [t, set] = useState<string>('light'); useEffect(() => set(document.documentElement.dataset.theme ?? 'light'), []);
  return [t, () => { const n = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('theme', n); } catch { /* private mode */ } set(n); }] as const;
}
function UserMenu() {
  const { me, demo, confirm } = useApp(), [theme, flip] = useTheme(), q = useQueue();
  async function out() { if (q.length && !(await confirm(`${q.length} item(s) are still waiting to be sent from this device. They stay here until you sign in again with the same account.`, 'Sign out'))) return; await clearCaches().catch(() => {}); await api('auth/logout', {}).catch(() => {}); location.href = '/login'; }
  return (
    <Menu label="Account" btn="btn btn-ghost btn-icon" className="w-64" button={<span className="flex size-8 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-surface">{me.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>}>
      <div className="border-b px-2.5 pt-1.5 pb-2.5"><p className="font-bold">{me.name}</p><p className="truncate text-[13px] text-ink-2">{me.email}</p><p className="text-[13px] text-ink-2">{roleLabel(me.role)}</p></div>
      <div className="pt-1.5">{me.employee && <Link className={menuItem} href="/attendance"><Fingerprint size={16} />Check in / out</Link>}{demo ? <a className={menuItem} href="/login"><Users size={16} />Change role</a> : <Link className={menuItem} href="/account"><KeyRound size={16} />Change password</Link>}<button type="button" className={menuItem} onClick={flip}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button><button type="button" className={menuItem} onClick={out}><LogOut size={16} />Sign out</button></div>
    </Menu>
  );
}
function QueueButton() {
  const q = useQueue(), [open, set] = useState(false), [off, setOff] = useState(false), { toast } = useApp();
  useEffect(() => { const f = () => setOff(!navigator.onLine); f(); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, []);
  if (!q.length && !off) return null;
  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => set(true)}>{off ? <CloudOff size={16} /> : <CloudUpload size={16} />}<span className="max-sm:sr-only">{off ? 'Offline' : 'To send'}</span>{q.length > 0 && <span className="num">{q.length}</span>}</button>
      {open && <Dialog title={off ? 'You are offline' : 'Waiting to be sent'} onClose={() => set(false)} footer={<Button kind="primary" disabled={off || !q.length} onClick={() => sync((n) => toast(`${n} item(s) sent`))}>Send now</Button>}>
        <p className="text-ink-2">Attendance, daily reports, measurements, complaints and work-order updates are kept on this device and sent automatically when the connection returns.</p>
        <ul className="mt-3">{q.map((x) => <li key={x.id} className="border-t py-3"><p className="font-semibold">{x.label}</p><p className="text-[13px] text-ink-2">Saved {fmtDateTime(x.at)}</p>{x.error && <><p className="mt-1 text-bad">{x.error}</p><span className="mt-2 flex gap-2"><Button size="sm" onClick={() => retry(x.id)}>Try again</Button><Button size="sm" kind="danger" onClick={() => discard(x.id)}>Discard</Button></span></>}</li>)}</ul>
      </Dialog>}
    </>
  );
}
function BottomNav() {
  const { me, can } = useApp(), path = usePathname();
  const items = me.role === 'client'
    ? [{ href: '/dashboard', label: 'Home', I: House }, { href: '/e/tickets', label: 'Complaints', I: ListTodo }, { href: '/e/tickets/new', label: 'New', I: TicketPlus }, { href: '/e/workOrders', label: 'Visits', I: Wrench }]
    : [{ href: '/dashboard', label: 'Home', I: House }, ...(me.role === 'auditor' ? [] : [{ href: '/tasks', label: 'My tasks', I: ListTodo }]), ...(me.role === 'tech' || me.role === 'amc' ? [{ href: '/e/workOrders', label: 'Work orders', I: Wrench }] : can('dprs', 'view') ? [{ href: '/e/dprs', label: 'DPR', I: HardHatIcon }] : []), ...(me.employee ? [{ href: '/attendance', label: 'Attendance', I: Fingerprint }] : [])];
  return <nav aria-label="Quick" className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">{items.map(({ href, label, I }) => { const on = path === href; return <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={cx('flex h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-semibold', on ? 'text-brand' : 'text-ink-2')}><I size={21} strokeWidth={1.8} />{label}</Link>; })}</nav>;
}
const HardHatIcon = ({ size = 21 }: { size?: number | string; strokeWidth?: number | string }) => <Icon name="HardHat" size={Number(size)} />;
