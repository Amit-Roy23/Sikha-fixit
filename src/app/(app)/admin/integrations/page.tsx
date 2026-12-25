'use client';
import { Only } from '@/components/admin-only';
import { Badge, ErrorNote, PageHead, Skeleton } from '@/components/ui';
import { useApi } from '@/lib/api';

export default function Page() { return <Only><Integrations /></Only>; }
function Integrations() {
  const { data: d, error } = useApi('data/system');
  if (error) return <ErrorNote error={error} />; if (!d) return <Skeleton />;
  const rows: [string, string, string, string][] = [
    ['MongoDB', 'Connected', 'All records and files are stored in this database.', `Database name: ${d.database}. Set with MONGODB_URI in Vercel.`],
    ['Calls', 'Active', 'The Call button opens the phone app, then asks for a short note that is saved on the record.', 'No setup needed. Automatic call recording needs a telephony provider account.'],
    ['WhatsApp', 'Active', 'The WhatsApp button opens a chat with the contact and logs the conversation.', 'No setup needed. Automatic messages need a WhatsApp Business API account.'],
    ['Daily automation', d.lastDaily ? 'Active' : 'Pending', 'Creates PM work orders and periodic invoices, and sends renewal, expiry, SLA and stock alerts.', 'Runs through Vercel Cron, and also once a day when someone opens the app.'],
    ['Bank statements', 'Active', 'Statements are imported as CSV under Finance, Bank reconciliation.', 'No setup needed.'],
    ['Email and SMS', 'Not set up', 'Alerts are shown inside the app.', 'Needs a provider account before it can be added.'],
  ];
  return <><PageHead title="Integrations" sub="What this system is connected to, and what each connection does." /><ul className="card">{rows.map(([n, s, a, b]) => <li key={n} className="grid gap-x-6 gap-y-1 border-b px-4 py-4 last:border-0 sm:grid-cols-[180px_120px_1fr]"><b>{n}</b><span><Badge tone={s === 'Not set up' ? 'mute' : s === 'Pending' ? 'warn' : 'good'}>{s}</Badge></span><span>{a}<span className="block text-ink-2">{b}</span></span></li>)}</ul></>;
}
