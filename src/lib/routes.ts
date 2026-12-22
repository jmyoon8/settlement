// 화면 주소의 규칙. 화면 파일은 src/app 에 주소와 같은 폴더로 있다:
//   회사  /owner/2026-11          /owner/dashboard/2026-11
//   딜러  /dealer/d-02/2026-11    /dealer/dashboard/d-02/2026-11
//   딜러 탭  /owner/dealers/2026-11   /owner/dealers/d-02/2026-11   회사 역할만 있다
//   처방  /prescriber/2026-11     대시보드가 없다
// 주소는 무엇을 부를지만 정한다. 무엇이 보일지는 언제나 API 가 정한다.

/** 정산을 보는 역할 */
export type Role = 'owner' | 'accountant' | 'viewer' | 'dealer';
/** 로그인하는 역할. 처방 담당은 정산 화면을 열지 못한다 */
export type AccountRole = Role | 'prescriber';
/** dealerId 는 딜러 화면에만 있다. 회사 화면은 빈 글자이고, 딜러를 고르는 것은 필터다 */
export type View = { role: Role; dealerId: string; month: string; tab?: 'dashboard' };
/** 처방 담당의 화면. 고를 수 있는 달은 달 목록 API 가 준다. 처방이 없는 달도 열린다 */
export type EntryView = { role: 'prescriber'; dealerId: string; month: string; tab?: never };
/** 딜러 탭. dealerId 가 빈 글자면 목록, 있으면 그 딜러의 상세다 */
export type DealersView = { role: Exclude<Role, 'dealer'>; dealerId: string; month: string; tab: 'dealers' };
export type Place = View | EntryView | DealersView;

export const ROLES: { value: AccountRole; label: string }[] = [
  { value: 'owner', label: '대표' },
  { value: 'accountant', label: '정산 담당' },
  { value: 'viewer', label: '보기 전용' },
  { value: 'dealer', label: '딜러' },
  { value: 'prescriber', label: '처방 담당' },
];
/** 정산을 보는 역할 가운데 딜러가 아닌 것. 주소에 딜러가 없다 */
export const COMPANY_ROLES: DealersView['role'][] = ['owner', 'accountant', 'viewer'];
export const DEALERS = Array.from({ length: 10 }, (_, i) => `d-${String(i + 1).padStart(2, '0')}`);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEALER_ID = /^d-\d{2}$/;

/** 그 역할에게 없는 탭은 버린다. 딜러 탭은 회사 역할에만, 대시보드는 처방 담당 말고 모두에게 있다 */
export function hrefOf({ role, tab, dealerId, month }: { role: AccountRole; dealerId: string; month: string; tab?: 'dashboard' | 'dealers' | undefined }) {
  const dealers = tab === 'dealers' && role !== 'dealer' && role !== 'prescriber';
  return `/${[role, dealers && tab, tab === 'dashboard' && role !== 'prescriber' && tab, (dealers || role === 'dealer') && dealerId, month].filter(Boolean).join('/')}`;
}

/** 정산 내역, 대시보드, 처방 화면의 주소 조각을 읽는다. 딜러 탭은 parseDealers 가 읽는다. 딜러가 빠지면 기본값으로 채우고, 모양이 틀리거나 달이 없으면 null 이다. 회사 주소에 붙은 딜러는 버린다(예전 주소) */
export function parsePath(segments: string[]): View | EntryView | null {
  const [first, ...rest] = segments;
  const role = ROLES.find((r) => r.value === first)?.value;
  if (!role) return null;
  if (role === 'prescriber') return rest.length === 1 && MONTH.test(rest[0]!) ? { role, dealerId: '', month: rest[0]! } : null;
  const tab = rest[0] === 'dashboard' && rest.shift() ? { tab: 'dashboard' as const } : {};
  const given = rest[0] && DEALER_ID.test(rest[0]) && rest.shift();
  const dealerId = role === 'dealer' ? given || 'd-01' : '';
  const month = rest.shift() ?? '';
  return rest.length === 0 && MONTH.test(month) ? { role, dealerId, month, ...tab } : null;
}

/** 딜러 탭의 주소 조각을 읽는다. 회사 역할이 아니거나 딜러 번호나 달의 모양이 틀리면 null 이다 */
export function parseDealers([first, tab, ...rest]: string[]): DealersView | null {
  const role = COMPANY_ROLES.find((r) => r === first);
  const month = rest.pop() ?? '';
  const [dealerId = '', ...more] = rest;
  return role && tab === 'dealers' && !more.length && MONTH.test(month) && (!dealerId || DEALER_ID.test(dealerId)) ? { role, dealerId, month, tab } : null;
}

/** 우리 화면의 주소면 어느 화면이든 읽는다 */
export const parsePlace = (segments: string[]): Place | null => parsePath(segments) ?? parseDealers(segments);

/** 달만 빠진 우리 화면의 주소(/owner). 어느 달인지는 DB 가 알아서 첫 화면으로 보낸다 */
export const lacksMonth = (segments: string[]) => !parsePlace(segments) && !!parsePlace([...segments, '2000-01']);

/** 로그인 뒤에 돌아갈 주소(/login?to=…). 우리 화면의 주소로 다시 지어서, 다른 사이트로 보내는 글자는 버려진다 */
export function pathAfterLogin(search: string): string | null {
  const [path = '', ...query] = (new URLSearchParams(search).get('to') ?? '').split('?');
  const view = path.startsWith('/') && !path.startsWith('//') && parsePlace(path.split('/').filter(Boolean));
  return view ? [hrefOf(view), ...query].join('?') : null;
}

export const dealerLabel = (id: string) => (id ? `딜러 ${Number(id.slice(2))}` : '전체 딜러');
