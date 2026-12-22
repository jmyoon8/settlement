import { dealerLabel, DEALERS, hrefOf, type AccountRole, type Place } from './routes.ts';

export type Account = { id: string; password: string; name: string; role: AccountRole; dealerId: string };

/**
 * 써 보는 사람에게 로그인 화면에서 그대로 보여 주는 계정이다. 그래서 비밀번호를 감추지 않는다.
 * 서버는 demo_accounts의 비밀번호 해시를 검증한다. 이 목록은 공개 체험용이다.
 */
export const ACCOUNTS: Account[] = [
  { id: 'owner', password: 'owner1234', name: '대표', role: 'owner', dealerId: '' },
  { id: 'accountant', password: 'accountant1234', name: '정산 담당', role: 'accountant', dealerId: '' },
  { id: 'viewer', password: 'viewer1234', name: '보기 전용', role: 'viewer', dealerId: '' },
  { id: 'prescriber', password: 'prescriber1234', name: '처방 담당', role: 'prescriber', dealerId: '' },
  // dealer1 / dealer1234, dealer2 / dealer2234, … dealer10 / dealer10234
  ...DEALERS.map((dealerId, i): Account => ({ id: `dealer${i + 1}`, password: `dealer${i + 1}234`, name: dealerLabel(dealerId), role: 'dealer', dealerId })),
];

/** 이 계정이 열어도 되는 화면인지. 딜러는 자기 딜러 ID 만 된다 */
export const canOpen = (account: Account, view: Place) => account.role === view.role && (account.role !== 'dealer' || account.dealerId === view.dealerId);

/** 로그인하면 처음 여는 화면. 달은 서버가 DB 에서 읽어 준다 */
export const homeOf = ({ role, dealerId }: Account, month: string) => hrefOf({ role, dealerId, month, tab: 'dashboard' });
