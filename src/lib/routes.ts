// 화면 주소의 규칙. 화면 파일은 src/app 에 주소와 같은 폴더로 있다:
//   회사  /owner/2026-11          /owner/dashboard/2026-11
//   딜러  /dealer/d-02/2026-11    /dealer/dashboard/d-02/2026-11
// 주소는 무엇을 부를지만 정한다. 무엇이 보일지는 언제나 API 가 정한다.

export type Role = 'owner' | 'accountant' | 'viewer' | 'dealer';
/** dealerId 는 딜러 화면에만 있다. 회사 화면은 빈 글자이고, 딜러를 고르는 것은 필터다 */
export type View = { role: Role; dealerId: string; month: string; tab?: 'dashboard' };

export const ROLES: { value: Role; label: string }[] = [
  { value: 'owner', label: '대표' },
  { value: 'accountant', label: '정산 담당' },
  { value: 'viewer', label: '보기 전용' },
  { value: 'dealer', label: '딜러' },
];
/** 딜러가 아닌 역할. 주소에 딜러가 없다 */
export const COMPANY_ROLES: Role[] = ['owner', 'accountant', 'viewer'];
export const DEALERS = Array.from({ length: 10 }, (_, i) => `d-${String(i + 1).padStart(2, '0')}`);
/** 예시 자료가 있는 달 */
export const MONTHS = ['2026-10', '2026-11'];
export const LATEST_MONTH = '2026-11';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEALER_ID = /^d-\d{2}$/;

export const hrefOf = ({ role, tab, dealerId, month }: View) => `/${[role, tab, role === 'dealer' && dealerId, month].filter(Boolean).join('/')}`;

/** 주소 조각을 읽는다. 달이나 딜러가 빠지면 기본값으로 채우고, 모양이 틀리면 null 이다. 회사 주소에 붙은 딜러는 버린다(예전 주소) */
export function parsePath(segments: string[]): View | null {
  const [first, ...rest] = segments;
  const role = ROLES.find((r) => r.value === first)?.value;
  if (!role) return null;
  const tab = rest[0] === 'dashboard' && rest.shift() ? { tab: 'dashboard' as const } : {};
  const given = rest[0] && DEALER_ID.test(rest[0]) && rest.shift();
  const dealerId = role === 'dealer' ? given || 'd-01' : '';
  const month = rest.shift() ?? LATEST_MONTH;
  return rest.length === 0 && MONTH.test(month) ? { role, dealerId, month, ...tab } : null;
}

/** 로그인 뒤에 돌아갈 주소(/login?to=…). 우리 화면의 주소로 다시 지어서, 다른 사이트로 보내는 글자는 버려진다 */
export function pathAfterLogin(search: string): string | null {
  const [path = '', ...query] = (new URLSearchParams(search).get('to') ?? '').split('?');
  const view = path.startsWith('/') && !path.startsWith('//') && parsePath(path.split('/').filter(Boolean));
  return view ? [hrefOf(view), ...query].join('?') : null;
}

export const dealerLabel = (id: string) => (id ? `딜러 ${Number(id.slice(2))}` : '전체 딜러');
