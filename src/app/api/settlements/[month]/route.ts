import { getSettlement, refuse } from '../../../../server/api.ts';
import { accountFromCookie } from '../../../../server/session.ts';
import { loadDataset } from '../../../../server/store.ts';

const log = (line: string) => console.error(line);

export async function GET(request: Request, ctx: RouteContext<'/api/settlements/[month]'>) {
  const { month } = await ctx.params;
  const account = accountFromCookie(request.headers.get('cookie'));
  const query = new URL(request.url).searchParams;
  // 보는 사람은 로그인한 계정만이 정한다. 요청이 보낸 역할 헤더는 넘기지 않는다
  // 요청마다 파일이 바뀌었는지 본다 — 확정한 결과가 서버를 다시 띄우지 않아도 보인다
  const out = account
    ? getSettlement(
        { month, format: query.get('format'), dealer: query.getAll('dealer'), pharma: query.getAll('pharma'), met: query.get('met'), q: query.get('q'), headers: { 'x-role': account.role, 'x-dealer-id': account.dealerId } },
        loadDataset,
        log,
      )
    : refuse('login_required', log);
  return new Response(out.body, { status: out.status, headers: out.headers });
}
