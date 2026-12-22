import { errorBody, ERRORS } from '../../../domain/errors.ts';
import { homeOf } from '../../../lib/accounts.ts';
import { respond } from '../../../server/answer.ts';
import { getMe } from '../../../server/api.ts';
import { findAccount, issueToken, sessionCookie } from '../../../server/session.ts';
import { dealerName } from '../../../server/store.ts';

const noStore = { 'cache-control': 'no-store' };

/** 로그인한 사람의 이름 */
export const GET = (request: Request) => respond(request, (account, log) => getMe(account, dealerName, log));

/** 로그인. 아이디가 틀렸는지 비밀번호가 틀렸는지는 알리지 않는다 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const account = findAccount(body?.id, body?.password);
  if (!account) return Response.json(errorBody('login_failed'), { status: ERRORS.login_failed.status, headers: noStore });
  return Response.json(
    { home: homeOf(account) },
    { headers: { ...noStore, 'set-cookie': sessionCookie(issueToken(account.id)) } },
  );
}

/** 로그아웃 */
export function DELETE() {
  return new Response(null, { status: 204, headers: { ...noStore, 'set-cookie': sessionCookie('') } });
}
