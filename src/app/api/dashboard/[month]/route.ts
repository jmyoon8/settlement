import { getDashboard, refuse } from '../../../../server/api.ts';
import { accountFromCookie } from '../../../../server/session.ts';
import { loadDataset } from '../../../../server/store.ts';

const log = (line: string) => console.error(line);

export async function GET(request: Request, ctx: RouteContext<'/api/dashboard/[month]'>) {
  const { month } = await ctx.params;
  const account = accountFromCookie(request.headers.get('cookie'));
  // 보는 사람은 로그인한 계정만이 정한다
  const out = account ? getDashboard({ month, headers: { 'x-role': account.role, 'x-dealer-id': account.dealerId } }, loadDataset, log) : refuse('login_required', log);
  return new Response(out.body, { status: out.status, headers: out.headers });
}
