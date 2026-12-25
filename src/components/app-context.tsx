'use client';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleAlert, X } from 'lucide-react';
import { getEntity } from '@/config';
import type { Entity, Field } from '@/config/types';
import type { Role } from '@/config/roles';
import { visibleFields } from '@/server/perm';
import { Button, Dialog } from './ui';

export interface Me { id: string; name: string; email: string; role: Role; employee?: string | null; client?: string | null }
type Verb = 'view' | 'create' | 'edit' | 'act' | 'export';
export interface AppData { demo: boolean; me: Me; perms: Record<string, string>; masters: Record<string, string[]>; company: Record<string, string>; }
interface App extends AppData {
  can: (entity: string, v: Verb) => boolean; is: (...roles: Role[]) => boolean;
  fields: (e: Entity) => Field[]; toast: (text: string, kind?: 'ok' | 'bad') => void; confirm: (text: string, yes?: string) => Promise<boolean>;
}
const Ctx = createContext<App>(null!);
export const useApp = () => useContext(Ctx);
const LETTER: Record<Verb, string> = { view: 'v', create: 'c', edit: 'e', act: 'a', export: 'x' };

export function AppProvider({ data, children }: { data: AppData; children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string; kind: string }[]>([]), [ask, setAsk] = useState<{ text: string; yes: string; done: (v: boolean) => void } | null>(null), n = useRef(0);
  const toast = useCallback((text: string, kind: 'ok' | 'bad' = 'ok') => { const id = ++n.current; setToasts((t) => [...t.slice(-2), { id, text, kind }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'bad' ? 9000 : 5000); }, []);
  const confirm = useCallback((text: string, yes = 'Continue') => new Promise<boolean>((done) => setAsk({ text, yes, done })), []);
  const app = useMemo<App>(() => ({
    ...data, toast, confirm,
    can: (e, v) => !!data.perms[e]?.includes(LETTER[v]),
    is: (...r) => data.me.role === 'super_admin' || r.includes(data.me.role),
    fields: (e) => visibleFields(data.me.role, e).filter((f) => !f.hidden),
  }), [data, toast, confirm]);
  const close = (v: boolean) => { ask?.done(v); setAsk(null); };
  return (
    <Ctx.Provider value={app}>
      {children}
      <div aria-live="polite" className="no-print fixed right-4 bottom-20 left-4 z-[60] flex flex-col items-end gap-2 sm:left-auto lg:bottom-4">
        {toasts.map((t) => <div key={t.id} className="menu flex w-full max-w-md items-start gap-3 p-3.5 sm:w-auto sm:min-w-72">{t.kind === 'ok' ? <CircleCheck size={19} className="mt-px shrink-0 text-good" /> : <CircleAlert size={19} className="mt-px shrink-0 text-bad" />}<p className="min-w-0 flex-1 font-medium">{t.text}</p><button type="button" aria-label="Dismiss" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}><X size={16} /></button></div>)}
      </div>
      {ask && <Dialog title="Please confirm" onClose={() => close(false)} footer={<><Button onClick={() => close(false)}>Go back</Button><Button kind="primary" autoFocus onClick={() => close(true)}>{ask.yes}</Button></>}><p>{ask.text}</p></Dialog>}
    </Ctx.Provider>
  );
}
/** Address of a record. */
export const recordHref = (entity?: string, id?: string) => (entity && id && getEntity(entity) ? `/e/${entity}/${id}` : '#');
