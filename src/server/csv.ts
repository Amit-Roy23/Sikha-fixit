/** Leading = + - @ would run as a formula in Excel; prefix text cells, keep real numbers. */
const cell = (v: any) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (head: string[], rows: any[][]) => '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
export const csvResponse = (name: string, body: string) => new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name.replace(/[^\w.-]+/g, '-')}.csv"`, 'Cache-Control': 'no-store' } });
