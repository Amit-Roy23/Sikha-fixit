import { route, query, listQuery } from '@/server/http';
import { getCtx } from '@/server/auth';
import { list, must, require_ } from '@/server/engine';
import { visibleFields } from '@/server/perm';
import { roleLabel } from '@/config/roles';
import { newId } from '@/server/db';
import { c } from '@/server/ctx';
import { csvResponse, toCsv } from '@/server/csv';
import { today } from '@/lib/format';

export const GET = route<{ entity: string }>(async (req, { entity }) => {
  const ctx = await getCtx(), e = must(entity), q = listQuery(query(req));
  require_(ctx, e, 'export');
  const { rows, refs, total } = await list(ctx, e, { ...q, page: 1, limit: 5000 });
  const fields = visibleFields(ctx.user.role, e).filter((f) => !['table', 'files', 'password'].includes(f.type) && !f.hidden);
  const show = (f: (typeof fields)[number], v: any) => f.type === 'refs' ? (v ?? []).map((x: string) => refs[x]?.label ?? '').join('; ') : f.type === 'ref' || f.type === 'line' ? refs[v]?.label ?? '' : f.type === 'bool' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.join('; ') : f.key === 'role' ? roleLabel(v) : v;
  await c(ctx, 'exports').insertOne({ _id: newId(), at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, kind: 'list', name: e.plural, rows: rows.length, filters: req.nextUrl.search.slice(0, 500) });
  const res = csvResponse(`${e.plural}-${today()}`, toCsv(['ID', 'Status', ...fields.map((f) => f.label), 'Created on', 'Created by'], rows.map((r) => [r.no, r.status, ...fields.map((f) => show(f, r[f.key])), r.createdAt, r.createdByName])));
  if (total > rows.length) res.headers.set('X-Truncated', String(total));
  return res;
});
