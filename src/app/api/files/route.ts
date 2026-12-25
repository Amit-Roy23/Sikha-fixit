import { route, json } from '@/server/http';
import { getCtx } from '@/server/auth';
import { startUpload } from '@/server/files';

export const POST = route(async (req) => startUpload(await getCtx(), await json(req)));
