export const TZ = 'Asia/Kolkata';
export const r2 = (n: any) => Math.round(((Number(n) || 0) + Number.EPSILON) * 100) / 100;
export const r3 = (n: any) => Math.round(((Number(n) || 0) + Number.EPSILON) * 1000) / 1000;
export const sum = <T>(rows: T[] | undefined, f: (r: T) => any) => r3((rows ?? []).reduce((a, r) => a + (Number(f(r)) || 0), 0));

/** Today's date in India as YYYY-MM-DD, wherever the server runs. */
export const today = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ });
export const nowTime = (d = new Date()) => d.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const addDays = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10) + 'T00:00:00Z') - Date.parse(a.slice(0, 10) + 'T00:00:00Z')) / 864e5);
/** Adds months and clamps to the end of shorter months (31 Jan + 1 → 28 Feb). */
export const addMonths = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};
export const addHours = (iso: string, h: number) => new Date(Date.parse(iso) + h * 36e5).toISOString();
export const daysInMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const FREQ_MONTHS: Record<string, number> = { Monthly: 1, 'Bi-monthly': 2, Quarterly: 3, 'Half-yearly': 6, Yearly: 12 };
/** Indian financial year: 2026-04-01 → 2627 */
export const finYear = (ymd = today()) => { const [y, m] = ymd.split('-').map(Number); const s = m >= 4 ? y : y - 1; return `${String(s).slice(2)}${String(s + 1).slice(2)}`; };

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const n3 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
export const fmtMoney = (n: any) => (n === null || n === undefined || n === '' ? '–' : inr.format(Number(n)));
export const fmtMoney0 = (n: any) => inr0.format(Number(n) || 0);
export const fmtShort = (n: any) => {
  const v = Number(n) || 0, a = Math.abs(v), s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1)} K`;
  return `${s}₹${Math.round(a)}`;
};
export const fmtNum = (n: any) => (n === null || n === undefined || n === '' ? '–' : n3.format(Number(n)));
export const fmtDate = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T00:00:00Z' : d).toLocaleDateString('en-IN', { timeZone: d.length === 10 ? 'UTC' : TZ, day: '2-digit', month: 'short', year: 'numeric' }) : '–');
export const fmtDateTime = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '–');
export const fmtMonth = (m?: string | null) => (m ? new Date(m + '-01T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : '–');

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const w = (n: number): string => {
  if (n < 20) return ones[n];
  if (n < 100) return `${tens[Math.floor(n / 10)]} ${ones[n % 10]}`.trim();
  if (n < 1000) return `${ones[Math.floor(n / 100)]} Hundred ${w(n % 100)}`.trim();
  if (n < 1e5) return `${w(Math.floor(n / 1000))} Thousand ${w(n % 1000)}`.trim();
  if (n < 1e7) return `${w(Math.floor(n / 1e5))} Lakh ${w(n % 1e5)}`.trim();
  return `${w(Math.floor(n / 1e7))} Crore ${w(n % 1e7)}`.trim();
};
export const inWords = (n: number) => {
  const p = Math.round(Math.abs(n) * 100), r = Math.floor(p / 100), ps = p % 100;
  return `Rupees ${w(r) || 'Zero'}${ps ? ` and ${w(ps)} Paise` : ''} Only`;
};
