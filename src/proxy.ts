import { NextResponse, type NextRequest } from 'next/server.js';
import { canOpen } from './lib/accounts.ts';
import { hrefOf, lacksMonth, parsePlace } from './lib/routes.ts';
import { visitorOf } from './server/session.ts';

/**
 * 로그인에 따라 화면 주소를 나눈다. 로그인하지 않았으면 로그인 화면으로, 남의 화면 주소면 내 화면으로 보낸다.
 * 값을 지키는 곳은 여기가 아니라 정산 API 다. 여기는 헛걸음을 줄일 뿐이다.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const to = (path: string, query = '') => (path === pathname ? NextResponse.next() : NextResponse.redirect(new URL(path + query, request.url)));
  const segments = decoded(pathname).split('/').filter(Boolean);
  const view = parsePlace(segments);
  const account = await visitorOf(request.headers.get('cookie'));
  // 건네받은 주소로 왔으면 로그인한 뒤 그 주소로 돌아가게 적어 둔다
  if (!account) return to('/login', view ? `?to=${encodeURIComponent(hrefOf(view) + search)}` : '');
  // 첫 화면은 가장 최근 달인데 여기서는 DB 를 보지 않는다. DB 를 보는 route 가 이어서 보낸다
  if (pathname === '/' || pathname === '/login' || lacksMonth(segments)) return to('/api/home');
  // 화면 파일의 notFound() 는 뼈대가 먼저 나간 뒤라 200 으로 답할 때가 있다. 파일이 없는 주소로 돌려 처음부터 404 로 답한다
  if (!view) return NextResponse.rewrite(new URL('/404', request.url));
  // 딜러 ID 없이 /dealer 로 오면 내 ID 로 채운다. 목록의 조건은 그대로 넘긴다. 조건은 볼 수 있는 줄을 줄이기만 한다
  // 딜러 탭의 링크는 회사 역할끼리 건네도 보던 딜러를 지킨다
  const dealerId = account.dealerId || (view.tab === 'dealers' ? view.dealerId : '');
  return to(hrefOf(canOpen(account, view) ? view : { ...view, role: account.role, dealerId }), search);
}

/** 화면은 %6fwner 를 owner 로 읽는다. 여기서도 같게 읽는다. 풀 수 없는 글자면 그대로 두고 Next 가 거절하게 한다 */
function decoded(path: string) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export const config = { matcher: ['/((?!api/|_next/|icon.svg).*)'] };
