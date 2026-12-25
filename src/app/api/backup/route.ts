import { route } from '@/server/http';
import { getCtx } from '@/server/auth';
import { ENTITY_LIST } from '@/config';
import { newId } from '@/server/db';
import { c } from '@/server/ctx';
import { audit } from '@/server/engine';
import { assert } from '@/server/errors';
import { today } from '@/lib/format';

export const maxDuration = 300;
const EXTRA = ['settings', 'counters', 'journal', 'stockBalances', 'stockLedger', 'bankLines', 'audit', 'files', 'exports'];
/** Streams all records as JSON lines. Password hashes and signing secrets are left out. */
export const GET = route(async () => {
  const ctx = await getCtx(); assert(ctx.user.role === 'super_admin', 'Only a Super Admin can download a backup.', 403);
  await audit(ctx, 'settings', null, 'backup-download'); await c(ctx, 'backups').insertOne({ _id: newId(), at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name });
  const enc = new TextEncoder(), names = [...ENTITY_LIST.map((e) => e.key), ...EXTRA];
  async function* rows() { for (const n of names) for await (const d of c(ctx, n).find(n === 'settings' ? { _id: { $ne: 'auth' } } : {}, { projection: { password: 0 } })) yield enc.encode(JSON.stringify({ collection: n, doc: d }) + '\n'); }
  const it = rows();
  return new Response(new ReadableStream({ async pull(ctl) { const { value, done } = await it.next(); if (done) ctl.close(); else ctl.enqueue(value); }, async cancel() { await it.return(undefined); } }), { headers: { 'Content-Type': 'application/x-ndjson', 'Content-Disposition': `attachment; filename="shikha-fixit-backup-${today()}.jsonl"`, 'Cache-Control': 'no-store' } });
});
