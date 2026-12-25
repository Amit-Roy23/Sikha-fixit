import { route } from '@/server/http';
import { getCtx } from '@/server/auth';
import { putChunk, readFile } from '@/server/files';

type P = { id: string };
export const GET = route<P>(async (_req, { id }) => readFile(await getCtx(), id));
export const PUT = route<P>(async (req, { id }) => putChunk(await getCtx(), id, Number(req.nextUrl.searchParams.get('n')), Buffer.from(await req.arrayBuffer())));
