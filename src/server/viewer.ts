import { AppError } from '../domain/errors.ts';
import { ROLES, type AccountRole, type Dataset, type Role, type Viewer } from '../domain/types.ts';
import type { Account } from '../lib/accounts.ts';

/** 보는 사람(x-role, x-dealer-id). 요청에서 그대로 온 값이 아니라 로그인한 계정에서 채운 값이다 */
export type ViewerHeaders = Record<string, string | undefined>;

export const headersOf = ({ role, dealerId }: Account): ViewerHeaders => ({ 'x-role': role, 'x-dealer-id': dealerId });

/** 보는 사람을 읽고 검사한다. 계정 자료가 잘못됐어도 모르는 역할에는 아무것도 내보내지 않는다 */
export function viewerOf(headers: ViewerHeaders, data: Dataset, month: string): Viewer {
  const role = headers['x-role']?.trim();
  if (!role) throw new AppError('role_required');
  if (!ROLES.includes(role as Role)) throw new AppError('role_unknown');
  if (role !== 'dealer') return { role: role as Exclude<Role, 'dealer'> };
  const dealerId = headers['x-dealer-id']?.trim();
  if (!dealerId) throw new AppError('dealer_id_required');
  // 명단에서 빠진 딜러도 확정된 달의 자기 정산은 본다
  checkDealer(dealerId, data, month);
  return { role: 'dealer', dealerId };
}

export function checkDealer(dealerId: string, data: Dataset, month: string) {
  const known = data.dealers.some((d) => d.id === dealerId) || data.confirmed[month]?.rows.some((r) => r.dealerId === dealerId);
  if (!known) throw new AppError('dealer_unknown', dealerId);
}

/** 누구의 값인지 함께 알린다. 화면이 옛 계정의 것이면 이 값을 쓰지 않고 새로 연다 */
export const whoseHeader = ({ role, dealerId }: { role: AccountRole; dealerId?: string | undefined }) => ({ 'x-viewer': role === 'dealer' ? `dealer/${dealerId}` : role });
