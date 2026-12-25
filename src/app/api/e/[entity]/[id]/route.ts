import { route, json } from '@/server/http';
import { getCtx } from '@/server/auth';
import { detail, must, present, update } from '@/server/engine';

type P = { entity: string; id: string };
export const GET = route<P>(async (_req, { entity, id }) => detail(await getCtx(), must(entity), id));
export const PATCH = route<P>(async (req, { entity, id }) => { const ctx = await getCtx(), b = await json(req); return { doc: present(ctx, must(entity), await update(ctx, entity, id, b.data ?? {}, b.version)) }; });
