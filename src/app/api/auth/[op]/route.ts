import { route, json } from '@/server/http';
import { changePassword, getCtx, login, signOut } from '@/server/auth';
import { AppError } from '@/server/errors';

export const POST = route<{ op: string }>(async (req, { op }) => {
  if (op === 'logout') { await signOut(); return {}; }
  const b = await json(req);
  if (op === 'login') { await login(b.email ?? '', b.password ?? '', req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'local'); return {}; }
  if (op === 'password') { await changePassword(await getCtx(), b.current ?? '', b.next ?? ''); return { message: 'Password changed. Other devices were signed out.' }; }
  throw new AppError(404, 'Not found');
});
