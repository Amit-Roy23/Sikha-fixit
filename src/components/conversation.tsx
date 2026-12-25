'use client';
import { useState } from 'react';
import { MessageCircle, MessageSquarePlus, Phone } from 'lucide-react';
import type { Doc, Entity } from '@/config/types';
import { api, uid, useApi, type ApiError } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { validate, type Errors } from '@/lib/validate';
import { fieldOf, getEntity } from '@/config';
import { useApp } from './app-context';
import { FormField } from './fields';
import { Badge, Button, Dialog, Empty, ErrorNote, Skeleton } from './ui';
import { Files } from './value';

const intl = (p: string) => { const d = p.replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d.replace(/^0+/, ''); };
/** Call and WhatsApp open the phone's own app; the conversation is then recorded against the record. */
export function ContactButtons({ e, doc, onLogged }: { e: Entity; doc: Doc; onLogged: () => void }) {
  const { can } = useApp(), [log, setLog] = useState<string | null>(null), own = e.fields.find((f) => f.type === 'phone' && doc[f.key]), cl = e.key !== 'clients' && doc.client ? doc.client : null;
  const { data } = useApi(!own && cl && e.comms ? `lookup/clients?ids=${cl}` : null), c = data?.rows?.[0]?.data, phone: string | undefined = own ? doc[own.key] : c?.phone, name = own ? doc.contactName ?? doc.name : c?.contactName, may = can('communications', 'create');
  if (!phone && !(e.comms && may)) return null;
  const after = (ch: string) => { if (may && e.comms) setTimeout(() => setLog(ch), 400); };
  return (
    <>
      {phone && <a className="btn" href={`tel:${phone}`} onClick={() => after('Call')} title={`Call ${name ?? ''} ${phone}`}><Phone size={16} />Call</a>}
      {phone && <a className="btn" href={`https://wa.me/${intl(phone)}`} target="_blank" rel="noreferrer" onClick={() => after('WhatsApp')}><MessageCircle size={16} />WhatsApp</a>}
      {e.comms && may && <Button onClick={() => setLog('Note')}><MessageSquarePlus size={16} />Log conversation</Button>}
      {log && <LogDialog e={e} doc={doc} channel={log} contact={name} phone={phone} onClose={() => setLog(null)} onDone={() => { setLog(null); onLogged(); }} />}
    </>
  );
}
function LogDialog({ e, doc, channel, contact, phone, onClose, onDone }: { e: Entity; doc: Doc; channel: string; contact?: string; phone?: string; onClose: () => void; onDone: () => void }) {
  const app = useApp(), ce = getEntity('communications')!, fields = ['channel', 'direction', 'summary', 'nextAction', 'nextDate', 'assignedTo', 'files'].map((k) => fieldOf(ce, k)!), [v, setV] = useState<Doc>({ channel, direction: 'Outgoing', assignedTo: app.me.id, files: [] }), [errors, setErrors] = useState<Errors>({}), [busy, setBusy] = useState(false), [fail, setFail] = useState('');
  async function save() {
    const r = validate(fields, v); setErrors(r.errors); if (Object.keys(r.errors).length) return; setBusy(true); setFail('');
    try { await api('e/communications', { data: { ...v, contact: contact ?? null, phone: phone ?? null, client: e.key === 'clients' ? doc._id : doc.client ?? null, relatedEntity: e.key, relatedId: doc._id }, reqId: uid() }); app.toast('Conversation saved'); onDone(); } catch (x) { setFail((x as ApiError).message); setErrors((x as ApiError).fields ?? {}); setBusy(false); }
  }
  return <Dialog title={`Log conversation · ${doc.no}`} onClose={onClose} footer={<><Button onClick={onClose}>Not now</Button><Button kind="primary" busy={busy} onClick={save}>Save conversation</Button></>}>{fail && <div className="mb-3"><ErrorNote error={fail} /></div>}<div className="grid gap-4 sm:grid-cols-2">{fields.map((f) => <FormField key={f.key} f={f} value={v[f.key]} doc={v} errors={errors} onChange={(x) => setV({ ...v, [f.key]: x })} />)}</div></Dialog>;
}
export function Conversation({ e, id, tick }: { e: Entity; id: string; tick: number }) {
  const { data, error, reload } = useApi(`data/timeline?entity=${e.key}&id=${id}&t=${tick}`);
  if (error) return <ErrorNote error={error} retry={reload} />; if (!data) return <Skeleton rows={4} />;
  if (!data.rows.length) return <Empty title="No conversations yet">Use Call, WhatsApp or Log conversation to keep calls, messages, meetings and site visits with this record.</Empty>;
  return <ol className="space-y-4">{data.rows.map((x: Doc) => <li key={x._id} className="border-b pb-4 last:border-0 last:pb-0"><div className="flex flex-wrap items-center gap-2"><Badge tone="mute">{x.channel}</Badge><span className="text-ink-2">{x.direction} · {fmtDateTime(x.at)} · {x.createdByName}</span></div><p className="mt-1.5 max-w-3xl whitespace-pre-wrap">{x.summary}</p>{x.nextAction && <p className="mt-1 text-ink-2">Next: {x.nextAction}</p>}{x.files?.length > 0 && <div className="mt-2"><Files files={x.files} /></div>}</li>)}</ol>;
}
