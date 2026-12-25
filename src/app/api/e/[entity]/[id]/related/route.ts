import { route } from '@/server/http';
import { getCtx } from '@/server/auth';
import { must, related } from '@/server/engine';

export const GET = route<{ entity: string; id: string }>(async (_req, { entity, id }) => ({ groups: await related(await getCtx(), must(entity), id) }));
