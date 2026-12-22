import { homeOf } from '../../../lib/accounts.ts';
import { answer, send } from '../../../server/answer.ts';
import { visitorOf } from '../../../server/session.ts';
import { latestMonth, thisMonth } from '../../../server/store.ts';

/**
 * 로그인한 사람의 첫 화면으로 보낸다. 가장 최근 달은 DB 에 있는데 proxy 는 DB 를 보지 않아 여기로 넘긴다.
 * proxy 처럼 토큰만 보고 연다. 값은 그 화면이 부르는 API 가 지킨다. DB 가 안 되면 이번 달을 열고, 까닭은 화면이 API 에서 받는다.
 */
export const GET = (request: Request) =>
  send((log) =>
    answer(log, async () => {
      const account = await visitorOf(request.headers.get('cookie'));
      const location = account ? homeOf(account, await latestMonth().catch(() => thisMonth())) : '/login';
      return { status: 307, headers: { location, 'cache-control': 'no-store' }, body: '' };
    }),
  );
