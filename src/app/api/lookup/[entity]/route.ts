import { route, query } from '@/server/http';
import { getCtx } from '@/server/auth';
import { lookup } from '@/server/views';

export const GET = route<{ entity: string }>(async (req, { entity }) => lookup(await getCtx(), entity, query(req)));
