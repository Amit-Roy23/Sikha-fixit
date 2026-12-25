import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { AppProvider } from '@/components/app-context';
import { Shell } from '@/components/shell';
import { ENTITY_LIST } from '@/config';
import { currentUser } from '@/server/auth';
import { loadSettings } from '@/server/ctx';
import { col, DEMO, getDb, hasDb } from '@/server/db';
import { can } from '@/server/perm';

export const dynamic = 'force-dynamic';
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await headers();
  if (!hasDb()) redirect('/setup');
  const me = await currentUser(), db = await getDb();
  if (!me) redirect(DEMO || (await col(db, 'settings').findOne({ _id: 'setup' })) ? '/login' : '/setup');
  const settings = await loadSettings(db);
  const perms = Object.fromEntries(ENTITY_LIST.map((e) => [e.key, (['view', 'create', 'edit', 'act', 'export'] as const).filter((v) => can(me.role, settings, e, v)).map((v) => ({ view: 'v', create: 'c', edit: 'e', act: 'a', export: 'x' })[v]).join('')]));
  return <AppProvider data={{ demo: DEMO, me: { id: me.id, name: me.name, email: me.email, role: me.role, employee: me.employee, client: me.client }, perms, masters: settings.masters, company: settings.company }}><Suspense><Shell>{children}</Shell></Suspense></AppProvider>;
}
