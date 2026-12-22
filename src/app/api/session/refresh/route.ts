import { answer, checkOrigin, send } from '../../../../server/answer.ts';
import { renewLogin } from '../../../../server/logins.ts';
import { cookiesOf, tokenIn } from '../../../../server/session.ts';

/** 로그인 연장. 리프레시 토큰으로 두 토큰을 새로 준다 */
export const POST = (request: Request) =>
  send(async (log) => {
    const out = await answer(log, async () => {
      checkOrigin(request);
      const cookies = cookiesOf(await renewLogin(tokenIn(request.headers.get('cookie'), 'refresh')));
      return { status: 204, headers: { 'cache-control': 'no-store' }, body: '', cookies };
    });
    // 끝난 로그인의 쿠키가 남으면 proxy 가 로그인 화면 대신 정산 화면으로 돌려보낸다. DB 가 안 되는 것(503)이면 남겨 둔다
    return out.status === 401 ? { ...out, cookies: cookiesOf(null) } : out;
  });
