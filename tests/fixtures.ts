import type { ApiResponse } from '../src/server/answer.ts';
import { ACCOUNTS, type Account } from '../src/lib/accounts.ts';
import { getSettlement } from '../src/server/api.ts';
import { issue } from '../src/server/session.ts';
import type { Dataset, Prescription } from '../src/domain/types.ts';

export const MONTH = '2026-11';

export const rx = (id: string, dealerId: string, pharmaId: string, hospital: string, amount: number, over: Partial<Prescription> = {}): Prescription => ({
  id,
  month: MONTH,
  dealerId,
  pharmaId,
  hospital,
  amount,
  verified: true,
  ...over,
});

/**
 * 손으로 계산한 작은 자료(2026-11).
 * 알파제약 기준 1,000,000 — 합계 600,001 + 400,003 = 1,000,004 라서 채움
 *   홍길동 600,001: 45% = 270,000.45 → 270,000 / 30% = 180,000.3 → 180,000 / 회사 수익 90,000
 *   임꺽정 400,003: 45% = 180,001.35 → 180,001 / 33.33% = 133,320.9999 → 133,320 / 회사 수익 46,681
 * 베타약품 기준 500,000 — 합계가 딱 500,000 이라 미충족 → 모두 0원
 * 유령의원 처방은 미확인이라 어디에도 들지 않는다
 */
export const smallData = (): Dataset => ({
  pharmas: [
    { id: 'p-a', name: '알파제약', receivedRateBp: 4500, monthlyThreshold: 1_000_000 },
    { id: 'p-b', name: '베타약품', receivedRateBp: 4000, monthlyThreshold: 500_000 },
  ],
  dealers: [
    { id: 'd-x1', name: '홍길동', kind: 'employee', rates: { 'p-a': 3000, 'p-b': 2500 } },
    { id: 'd-x2', name: '임꺽정', kind: 'contractor', rates: { 'p-a': 3333 } },
  ],
  prescriptions: [
    rx('r1', 'd-x1', 'p-a', '하늘의원', 600_001),
    rx('r2', 'd-x2', 'p-a', '바다약국', 400_003),
    rx('r3', 'd-x1', 'p-b', '하늘의원', 500_000),
    rx('r4', 'd-x1', 'p-a', '유령의원', 999_999, { verified: false }),
  ],
  confirmed: {},
});

/** 제약사 하나(기준 1,000,000 · 받는 율 45%), 딜러 하나(30%) — 경계값용 */
export const oneDealer = (...amounts: number[]): Dataset => ({
  pharmas: [{ id: 'p-a', name: '알파제약', receivedRateBp: 4500, monthlyThreshold: 1_000_000 }],
  dealers: [{ id: 'd-x1', name: '홍길동', kind: 'employee', rates: { 'p-a': 3000 } }],
  prescriptions: amounts.map((amount, i) => rx(`r${i}`, 'd-x1', 'p-a', '하늘의원', amount)),
  confirmed: {},
});

export const as = (role: string, dealerId?: string) => ({ 'x-role': role, 'x-dealer-id': dealerId });

export const call = (data: Dataset, headers: Record<string, string | undefined>, format?: string, month = MONTH, log: (line: string) => void = () => {}): Promise<ApiResponse> =>
  getSettlement({ month, format: format ?? null, headers }, () => data, log);

export const accountOf = (id: string): Account => ACCOUNTS.find((a) => a.id === id)!;

/** 토큰만 맞고 DB 에는 없는 로그인의 쿠키. proxy 처럼 DB 를 안 보는 것의 시험에 쓴다. API 는 받지 않는다 */
export const cookieOf = async (id: string, use: 'access' | 'refresh' = 'access', at = new Date()) => `settlement_${use}=${await issue(use, { account: accountOf(id), login: '11111111-1111-4111-8111-111111111111' }, at)}`;
