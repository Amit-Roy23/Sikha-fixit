import { NextResponse, type NextRequest } from 'next/server';
import { AppError } from './errors';

const DUP: Record<string, string> = { email: 'This email already has a login.', project_date: 'A daily report for this project and date already exists.', employee_date: 'Attendance for this day already exists.', month: 'A payroll run for this month already exists.', no: 'Record number clash. Please try again.' };

/** Wraps a route: same-origin check for writes, and safe, readable errors. */
export function route<P>(fn: (req: NextRequest, params: P) => Promise<unknown>) {
  return async (req: NextRequest, { params }: { params: Promise<P> }) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method)) {
        const origin = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
        if (origin && new URL(origin).host !== host) throw new AppError(403, 'Request blocked: it came from another site.');
      }
      const out = await fn(req, await params);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e: any) {
      if (e instanceof AppError) return NextResponse.json({ error: e.message, fields: e.fields }, { status: e.status });
      if (e?.code === 11000) { const k = Object.keys(e.keyPattern ?? {}).join('_'); return NextResponse.json({ error: DUP[k] ?? 'This record already exists.' }, { status: 409 }); }
      if (e instanceof SyntaxError) return NextResponse.json({ error: 'The request could not be read.' }, { status: 400 });
      console.error(req.method, req.nextUrl.pathname, e);
      return NextResponse.json({ error: 'Something went wrong on the server. Please try again.' }, { status: 500 });
    }
  };
}
export const json = async (req: NextRequest) => { const b = await req.json(); if (!b || typeof b !== 'object' || Array.isArray(b)) throw new AppError(400, 'Invalid request'); return b as Record<string, any>; };
export const query = (req: NextRequest) => Object.fromEntries(req.nextUrl.searchParams) as Record<string, string>;
export const listQuery = (q: Record<string, string>) => ({ q: q.q, status: q.status, from: q.from, to: q.to, sort: q.sort, dir: q.dir, page: Number(q.page) || 1, limit: Number(q.limit) || 20, filters: Object.fromEntries(Object.entries(q).filter(([k]) => k.startsWith('f.')).map(([k, v]) => [k.slice(2), v])) });
