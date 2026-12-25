import { Binary } from 'mongodb';
import type { Doc } from '@/config/types';
import { getEntity } from '@/config';
import { newId } from './db';
import { c, type Ctx } from './ctx';
import { assert } from './errors';
import { scopeFilter } from './engine';
import { can, fieldVisible } from './perm';

export const MAX_FILE = 25 * 1024 * 1024, CHUNK = 3 * 1024 * 1024; // Vercel limits one request body to 4.5 MB
const OK = /^(image\/(jpeg|png|webp|gif|heic|heif)|video\/(mp4|webm|quicktime|3gpp)|application\/(pdf|msword|zip|vnd\.ms-excel|vnd\.openxmlformats-officedocument\.[\w.]+|acad|x-dwg)|text\/(plain|csv))$/;
const EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime', pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', txt: 'text/plain', dwg: 'application/acad', zip: 'application/zip' };

export async function startUpload(ctx: Ctx, b: Doc) {
  const name = String(b.name ?? 'file').replace(/[\\/\r\n"]/g, '_').slice(0, 150), size = Number(b.size), type = OK.test(b.type) ? b.type : EXT[name.split('.').pop()!.toLowerCase()];
  assert(type, 'This file type is not supported. Use photos, video, PDF, Office, CSV, DWG or ZIP files.'); assert(size > 0 && size <= MAX_FILE, 'Files can be up to 25 MB.');
  const day = new Date(Date.now() - 864e5).toISOString(), used = await c(ctx, 'files').countDocuments({ by: ctx.user.id, at: { $gt: day } }); assert(used < 500, 'Daily upload limit reached.', 429);
  const _id = newId(); await c(ctx, 'files').insertOne({ _id, name, type, size, by: ctx.user.id, byName: ctx.user.name, at: new Date().toISOString(), complete: false, links: [], chunks: Math.ceil(size / CHUNK) });
  return { id: _id, name, type, size, chunk: CHUNK };
}
export async function putChunk(ctx: Ctx, id: string, n: number, body: Buffer) {
  const f = await c(ctx, 'files').findOne({ _id: id, by: ctx.user.id }); assert(f && !f.complete, 'Upload not found', 404); assert(Number.isInteger(n) && n >= 0 && n < f.chunks && body.length <= CHUNK, 'Invalid upload part');
  assert(body.length === (n === f.chunks - 1 ? f.size - CHUNK * (f.chunks - 1) : CHUNK), 'The upload was cut off. Please try again.');
  await c(ctx, 'fileChunks').updateOne({ file: id, n }, { $set: { data: new Binary(body) }, $setOnInsert: { _id: newId() } }, { upsert: true });
  const complete = (await c(ctx, 'fileChunks').countDocuments({ file: id })) === f.chunks; if (complete) await c(ctx, 'files').updateOne({ _id: id }, { $set: { complete } });
  return { complete };
}
/** A file is readable by its uploader, or through a record the user can open. */
export async function readFile(ctx: Ctx, id: string) {
  const f = await c(ctx, 'files').findOne({ _id: id, complete: true }); assert(f, 'File not found', 404); let ok = f.by === ctx.user.id;
  for (const l of f.links) { if (ok) break; const e = getEntity(l.entity), fd = e?.fields.find((x) => x.key === l.field); if (e && fd && can(ctx.user.role, ctx.settings, e, 'view') && fieldVisible(ctx.user.role, e, fd)) ok = !!(await c(ctx, l.entity).findOne({ $and: [{ _id: l.id }, await scopeFilter(ctx, e)] }, { projection: { _id: 1 } })); }
  assert(ok, 'File not found', 404);
  let n = 0; const stream = new ReadableStream<Uint8Array>({ async pull(ctl) { const k = await c(ctx, 'fileChunks').findOne({ file: id, n }); if (!k) { ctl.close(); return; } n++; ctl.enqueue(new Uint8Array(k.data.buffer)); } });
  const inline = /^(image|video)\/|pdf$/.test(f.type);
  return new Response(stream, { headers: { 'Content-Type': f.type, 'Content-Length': String(f.size), 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'; object-src 'self'", 'Cache-Control': 'private, max-age=3600' } });
}
