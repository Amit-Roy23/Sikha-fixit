import { route, json } from '@/server/http';
import { demoLogin, prepareDemo } from '@/server/demo';

export const maxDuration = 300;
/** Without a role: loads the next part of the sample data. With a role: signs in as that demo user. */
export const POST = route(async (req) => { const b = await json(req); if (b.role) { await demoLogin(String(b.role)); return {}; } return prepareDemo(); });
