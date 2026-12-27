'use client';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, ChevronLeft, ChevronRight, Inbox, LoaderCircle, X } from 'lucide-react';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function Logo({ className = '', sub = true }: { className?: string; sub?: boolean }) {
  return (
    <span className={cx('inline-flex flex-col gap-1', className)} aria-label="Shikha Fixit – Construction and AMC">
      <span className="wordmark whitespace-nowrap text-[1.28em]">SHIKHA FIXIT</span>
      {sub && <span className="flex items-center gap-1.5 text-[.5em] font-semibold" aria-hidden><Bars /><span className="tracking-[.1em]">CONSTRUCTION AMC</span><Bars /></span>}
    </span>
  );
}
const Bars = () => <span className="flex h-[.62em] min-w-3 flex-1 flex-col justify-between"><i className="block h-[.2em] bg-current" /><i className="block h-[.2em] bg-current" /></span>;

const TONES: Record<string, string> = {
  good: 'bg-good-soft text-good', warn: 'bg-warn-soft text-warn', bad: 'bg-bad-soft text-bad', info: 'bg-info-soft text-info', mute: 'bg-mute-soft text-ink-2',
};
const STATUS: Record<string, string> = {};
const put = (t: string, s: string) => s.split('|').forEach((x) => { STATUS[x] = t; });
put('good', 'Active|Approved|Verified|Paid|Won|Awarded|Completed|Passed|Pass|OK|Present|Closed|Posted|Received|Done|Accepted|Available|Good|Issued|Activated');
put('warn', 'Submitted|Returned|Awaiting Approval|Awaiting Client|On Hold|Partially Paid|Partially Received|Half Day|Pending|On Notice|Unverified|Reopened|Rework|High|Under Maintenance|Investigating|Fair|Rectified|Resolved|Major|Medium|Suspended');
put('bad', 'Rejected|Lost|Cancelled|Critical|Failed|Fail|Overdue|Missed|Absent|Blacklisted|Terminated|Reversed|Down|Declined|Poor|Defect|Breached');
put('info', 'New|Open|In Progress|Assigned|Contacted|Qualified|Proposal|Negotiation|Preparing|Bid Submitted|Sent|Mobilisation|Practical Completion|Defect Liability|Scheduled|Planned|Work Order Created|Validated|Calculated|Onboarding|Reported|Identified|Renewed');
export const statusTone = (s?: string) => STATUS[s ?? ''] ?? 'mute';
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  return <span className={cx('inline-flex items-center rounded-[5px] px-2 py-0.5 text-[12.5px] font-semibold whitespace-nowrap', TONES[tone ?? statusTone(String(children))])}>{children}</span>;
}
export const Spinner = ({ size = 18 }: { size?: number }) => <LoaderCircle size={size} className="animate-spin" aria-label="Loading" />;

export function Button({ busy, children, className = '', kind, size, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; kind?: 'primary' | 'danger' | 'ghost'; size?: 'sm' }) {
  return <button type="button" {...p} disabled={p.disabled || busy} className={cx('btn', kind && `btn-${kind}`, size && 'btn-sm', className)}>{busy && <Spinner size={16} />}{children}</button>;
}
export function PageHead({ title, sub, children, back }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        {back && <Link href={back.href} className="mb-1 inline-flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink"><ChevronLeft size={15} />{back.label}</Link>}
        <h1 className="text-[25px] leading-tight font-bold tracking-[-.01em]">{title}</h1>
        {sub && <p className="mt-1 text-ink-2">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
export function Card({ title, action, children, className = '', pad = true }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('card min-w-0', className)}>
      {(title || action) && <div className="flex min-h-[50px] flex-wrap items-center justify-between gap-2 px-4 pt-2"><h2 className="text-[15.5px] font-bold">{title}</h2>{action}</div>}
      <div className={pad ? 'p-4 pt-2' : ''}>{children}</div>
    </section>
  );
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center px-6 py-12 text-center"><span className="mb-3 flex size-14 items-center justify-center rounded-full bg-brand-soft text-brand"><Inbox size={26} strokeWidth={1.6} /></span><p className="font-semibold">{title}</p>{children && <p className="mt-1 max-w-md text-ink-2">{children}</p>}{action && <div className="mt-4">{action}</div>}</div>;
}
export function ErrorNote({ error, retry }: { error?: { message: string } | string | null; retry?: () => void }) {
  if (!error) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-bad-soft px-4 py-3 text-bad"><CircleAlert size={18} className="shrink-0" /><span className="min-w-0 flex-1 font-medium">{typeof error === 'string' ? error : error.message}</span>{retry && <Button size="sm" onClick={retry}>Try again</Button>}</div>;
}
export const Skeleton = ({ rows = 6 }: { rows?: number }) => <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skel h-5" style={{ width: `${96 - ((i * 17) % 38)}%` }} />)}</div>;

export function Dialog({ title, onClose, children, wide, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); document.documentElement.style.overflow = 'hidden'; return () => { document.documentElement.style.overflow = ''; }; }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); if (e.target === ref.current) onClose(); }} className={cx('w-[calc(100vw-24px)] rounded-xl bg-raised p-0 shadow-[var(--shadow)]', wide ? 'max-w-4xl' : 'max-w-lg')}>
      <div className="flex max-h-[calc(100dvh-24px)] flex-col">
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-2"><h2 id={id} className="pt-1.5 text-lg leading-tight font-bold">{title}</h2><button type="button" onClick={onClose} className="btn btn-ghost btn-icon btn-sm -mr-2" aria-label="Close"><X size={18} /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t px-5 py-3">{footer}</div>}
      </div>
    </dialog>
  );
}
/** Popover menu that closes on outside click, Escape or when an item is chosen. */
export function Menu({ button, children, align = 'right', className = 'w-60', label, btn = 'btn' }: { button: ReactNode; children: ReactNode | ((close: () => void) => ReactNode); align?: 'left' | 'right'; className?: string; label?: string; btn?: string }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) set(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { set(false); ref.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-expanded={open} aria-label={label} onClick={() => set(!open)} className={btn}>{button}</button>
      {open && <div className={cx('menu absolute z-40 mt-1.5 max-h-[70dvh] max-w-[calc(100vw-24px)] overflow-y-auto p-1.5', align === 'right' ? 'right-0' : 'left-0', className)}>{typeof children === 'function' ? children(() => set(false)) : <div onClick={() => set(false)}>{children}</div>}</div>}
    </div>
  );
}
export const menuItem = 'flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left font-medium hover:bg-brand-soft';

export function Tabs({ tabs, value, onChange }: { tabs: { key: string; label: string; count?: number }[]; value: string; onChange: (k: string) => void }) {
  return (
    <div role="tablist" className="scroll-x mb-4 flex gap-5 border-b">
      {tabs.map((t) => <button key={t.key} role="tab" type="button" aria-selected={value === t.key} onClick={() => onChange(t.key)} className={cx('-mb-px flex min-h-11 items-center gap-1.5 border-b-2 font-semibold whitespace-nowrap', value === t.key ? 'border-brand text-brand' : 'border-transparent text-ink-2 hover:text-ink')}>{t.label}{t.count !== undefined && <span className="num text-[12.5px] font-medium text-ink-3">{t.count}</span>}</button>)}
    </div>
  );
}
export function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-ink-2">
      <span className="num">{total ? `${(page - 1) * limit + 1}–${Math.min(total, page * limit)} of ${total.toLocaleString('en-IN')}` : '0 records'}</span>
      {pages > 1 && <span className="flex items-center gap-2"><Button size="sm" className="btn-icon" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={17} /></Button><span className="num">Page {page} of {pages}</span><Button size="sm" className="btn-icon" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={17} /></Button></span>}
    </div>
  );
}
export function Meter({ value, plan, tone = 'var(--s1)' }: { value: number; plan?: number; tone?: string }) {
  const v = Math.min(100, Math.max(0, value || 0));
  return <span role="img" aria-label={`${v}%${plan !== undefined ? `, planned ${plan}%` : ''}`} className="relative block h-2 w-full rounded-full bg-sunken"><i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${v}%`, background: tone }} />{plan !== undefined && <i className="absolute -inset-y-0.5 w-0.5 bg-ink" style={{ left: `calc(${Math.min(100, plan)}% - 1px)` }} />}</span>;
}
export const Table = ({ head, children, className = '' }: { head: ReactNode; children: ReactNode; className?: string }) => <div className="scroll-x"><table className={cx('w-full border-collapse', className)}><thead><tr className="thead border-b">{head}</tr></thead><tbody>{children}</tbody></table></div>;
export const Th = ({ children, r }: { children?: ReactNode; r?: boolean }) => <th scope="col" className={cx('th px-4 py-2', r && '!text-right')}>{children}</th>;
export const Td = ({ children, r, className = '' }: { children?: ReactNode; r?: boolean; className?: string }) => <td className={cx('px-4 py-2.5 align-top', r && 'num text-right', className)}>{children}</td>;
