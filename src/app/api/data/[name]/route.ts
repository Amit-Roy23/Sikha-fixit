import { route, json, query } from '@/server/http';
import { getCtx } from '@/server/auth';
import { AppError } from '@/server/errors';
import { COMMANDS, VIEWS } from '@/server/views';

export const GET = route<{ name: string }>(async (req, { name }) => { if (!Object.hasOwn(VIEWS, name)) throw new AppError(404, 'Not found'); return VIEWS[name](await getCtx(), query(req)); });
export const POST = route<{ name: string }>(async (req, { name }) => { if (!Object.hasOwn(COMMANDS, name)) throw new AppError(404, 'Not found'); return COMMANDS[name](await getCtx(), await json(req)); });
