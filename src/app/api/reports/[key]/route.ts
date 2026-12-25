import { route, query } from '@/server/http';
import { getCtx } from '@/server/auth';
import { cleanFilters, REPORTS, reportFor } from '@/server/reports';
import { newId } from '@/server/db';
import { c } from '@/server/ctx';
import { csvResponse, toCsv } from '@/server/csv';
import { today } from '@/lib/format';

export const GET = route<{ key: string }>(async (req, { key }) => {
  const ctx = await getCtx(), q = query(req);
  if (key === 'catalogue') return { rows: REPORTS.filter((r) => ctx.user.role === 'super_admin' || r.roles.includes(ctx.user.role)).map(({ run: _run, roles: _roles, ...r }) => r) };
  const r = reportFor(ctx, key), f = cleanFilters(q), out = await r.run(ctx, f);
  if (q.format !== 'csv') return { key, label: r.label, desc: r.desc, filters: r.filters, ...out };
  await c(ctx, 'exports').insertOne({ _id: newId(), at: new Date().toISOString(), by: ctx.user.id, byName: ctx.user.name, kind: 'report', name: r.label, rows: out.rows.length, filters: JSON.stringify(f) });
  return csvResponse(`${r.label}-${today()}`, toCsv(out.columns.map((x) => x.label), [...out.rows.map((x) => out.columns.map((y) => x[y.key])), ...(out.totals && Object.keys(out.totals).length ? [out.columns.map((y, i) => (i === 0 ? 'Total' : out.totals![y.key]))] : [])]));
});
