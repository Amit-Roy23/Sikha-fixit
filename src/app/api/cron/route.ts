import { route } from '@/server/http';
import { runDaily, slaWatch } from '@/server/daily';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
/** Called by Vercel Cron. Safe to call at any time: the work is claimed once per day. */
export const GET = route(async () => { await slaWatch(); return { ran: (await runDaily()).ran }; });
