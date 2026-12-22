import { AppError, errorBody, ERRORS } from '../../../domain/errors.ts';
import { homeOf } from '../../../lib/accounts.ts';
import { answer, bodyOf, checkOrigin, respond, send } from '../../../server/answer.ts';
import { getMe } from '../../../server/api.ts';
import { endLogin, findAccount, startLogin } from '../../../server/logins.ts';
import { cookiesOf, tokenIn } from '../../../server/session.ts';
import { dealerName, latestMonth } from '../../../server/store.ts';

const noStore = { 'cache-control': 'no-store' };

/** 로그인한 사람의 이름 */
export const GET = (request: Request) => respond(request, 'readMe', (account, log) => getMe(account, dealerName, log));

/** 로그인. 아이디가 틀렸는지 비밀번호가 틀렸는지는 알리지 않는다. 토큰은 쿠키로만 주고 본문에 싣지 않는다 */
export const POST = (request: Request) =>
  send((log) =>
    answer(log, async () => {
      const headers = { ...noStore, 'content-type': 'application/json' };
      // 깨진 본문도 틀린 비밀번호와 같은 문장으로 답한다
      const body = (await bodyOf(request).catch((error) => {
        if (error instanceof AppError && error.code === 'body_invalid') return null;
        throw error;
      })) as { id?: unknown; password?: unknown } | null; // as: 두 칸은 findAccount 가 글자인지 본다
      const account = await findAccount(body?.id, body?.password);
      if (!account) return { status: ERRORS.login_failed.status, headers, body: JSON.stringify(errorBody('login_failed')) };
      const home = homeOf(account, await latestMonth());
      const cookies = cookiesOf(await startLogin(account));
      return { status: 200, headers, body: JSON.stringify({ home }), cookies };
    }),
  );

/** 로그아웃. 서버에서 끊지 못했어도(503) 이 브라우저의 쿠키는 지운다. 다른 사이트에서 보낸 것(403)이면 지우지 않는다 */
export function DELETE(request: Request) {
  const cookie = request.headers.get('cookie');
  return send(async (log) => {
    const out = await answer(log, async () => {
      checkOrigin(request);
      await endLogin({ access: tokenIn(cookie, 'access'), refresh: tokenIn(cookie, 'refresh') });
      return { status: 204, headers: noStore, body: '' };
    });
    return out.status === ERRORS.origin_invalid.status ? out : { ...out, cookies: cookiesOf(null) };
  });
}
