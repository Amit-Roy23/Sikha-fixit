import { route, json } from '@/server/http';
import { getCtx } from '@/server/auth';
import { act, must, present } from '@/server/engine';

export const POST = route<{ entity: string; id: string }>(async (req, { entity, id }) => {
  const ctx = await getCtx(), b = await json(req);
  const r = await act(ctx, entity, id, String(b.action), { remarks: b.remarks, input: b.input, version: b.version, reqId: typeof b.reqId === 'string' ? b.reqId.slice(0, 80) : undefined });
  return { ...r, doc: present(ctx, must(entity), r.doc) };
});
