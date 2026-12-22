import { errorBody, ERRORS } from '../../../domain/errors.ts';
import { homeOf } from '../../../lib/accounts.ts';
import { answer, respond, send } from '../../../server/answer.ts';
import { getMe } from '../../../server/api.ts';
import { endLogin, startLogin } from '../../../server/logins.ts';
import { cookiesOf, findAccount, tokenIn } from '../../../server/session.ts';
import { dealerName, latestMonth } from '../../../server/store.ts';

const noStore = { 'cache-control': 'no-store' };

/** 로그인한 사람의 이름 */
export const GET = (request: Request) => respond(request, 'readMe', (account, log) => getMe(account, dealerName, log));

/** 로그인. 아이디가 틀렸는지 비밀번호가 틀렸는지는 알리지 않는다. 토큰은 쿠키로만 주고 본문에 싣지 않는다 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const account = findAccount(body?.id, body?.password);
  if (!account) return Response.json(errorBody('login_failed'), { status: ERRORS.login_failed.status, headers: noStore });
  return send((log) =>
    answer(log, async () => {
      const home = homeOf(account, await latestMonth());
      const cookies = cookiesOf(await startLogin(account));
      return { status: 200, headers: { ...noStore, 'content-type': 'application/json' }, body: JSON.stringify({ home }), cookies };
    }),
  );
}

/** 로그아웃. 서버에서 끊지 못했어도(503) 이 브라우저의 쿠키는 지운다 */
export function DELETE(request: Request) {
  const cookie = request.headers.get('cookie');
  return send(async (log) => {
    const out = await answer(log, async () => {
      await endLogin({ access: tokenIn(cookie, 'access'), refresh: tokenIn(cookie, 'refresh') });
      return { status: 204, headers: noStore, body: '' };
    });
    return { ...out, cookies: cookiesOf(null) };
  });
}
