import { errorBody, ERRORS } from '../../../domain/errors.ts';
import { homeOf } from '../../../lib/accounts.ts';
import { getMe, refuse } from '../../../server/api.ts';
import { accountFromCookie, findAccount, issueToken, sessionCookie } from '../../../server/session.ts';
import { loadDataset } from '../../../server/store.ts';

const noStore = { 'cache-control': 'no-store' };

const log = (line: string) => console.error(line);

/** 로그인한 사람의 이름 */
export function GET(request: Request) {
  const account = accountFromCookie(request.headers.get('cookie'));
  const out = account ? getMe(account, loadDataset, log) : refuse('login_required', log);
  return new Response(out.body, { status: out.status, headers: out.headers });
}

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
