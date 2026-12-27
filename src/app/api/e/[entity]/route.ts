import { route, json, query, listQuery } from '@/server/http';
import { getCtx } from '@/server/auth';
import { create, list, must, present } from '@/server/engine';

type P = { entity: string };
export const GET = route<P>(async (req, { entity }) => list(await getCtx(), must(entity), { ...listQuery(query(req)), limit: Math.min(Number(query(req).limit) || 20, 200) }, true));
export const POST = route<P>(async (req, { entity }) => {
  const ctx = await getCtx(), b = await json(req);
  const doc = await create(ctx, entity, b.data ?? {}, typeof b.reqId === 'string' ? b.reqId.slice(0, 80) : undefined);
  return { doc: present(ctx, must(entity), doc) };
});
