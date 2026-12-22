import type { Ask } from './api.ts';
import type { DealersView } from './routes.ts';
import { request, type Cell, type Settlement } from './settlement-api.ts';

// 딜러 탭의 자료. 대표, 정산 담당, 보기 전용만 부를 수 있다. 딜러와 처방 담당에게는 언제나 403(forbidden)이다.
// 역할이 볼 수 없는 칸은 null 이나 0 이 아니라 칸이 없다. 화면은 columns 와 measures 에 있는 칸만 그린다. 역할로 나누지 않는다.
// 합계도 모두 응답에 있다. 화면은 금액을 더하지 않는다.

/** 묶은 값. 없는 칸은 그 역할이 볼 수 없거나(missed, 금액) 그 달에 없는 것이다(excludedAmount) */
export type Sum = {
  /** 정산 줄(제약사)의 수 */
  count: number;
  /** 지급 기준을 채우지 못한 줄의 수 */
  missed?: number;
  prescriptionAmount?: number;
  /** 최소 정산 금액에 못 미쳐 제외한 처방 금액. 최소 금액이 있는 달에만 있다 */
  excludedAmount?: number;
  received?: number;
  payout?: number;
  companyMargin?: number;
};
/** 이름은 그 달의 것이다. 확정한 달이면 확정할 때의 이름이라 지금 이름과 다를 수 있다 */
export type DealerSum = Sum & { dealerId: string; dealerName: string };

/** 딜러 목록의 응답. 이름 차례이고, 그 달에 처방이 없는 딜러도 0 으로 있다. 명단에서 빠진 딜러는 확정한 달에만 있다 */
export type DealerList = Pick<Settlement, 'month' | 'status' | 'confirmedAt' | 'role' | 'focus'> & {
  /** 표의 칸과 이름표. 첫 칸은 dealerName 이고 나머지는 Sum 의 칸이다 */
  columns: Cell[];
  dealers: DealerSum[];
  totals: Sum;
};

/** 한 딜러의 응답. columns, rows, totals, total 은 정산 API 에서 이 딜러만 골랐을 때와 같다 */
export type DealerDetail = Pick<Settlement, 'month' | 'status' | 'confirmedAt' | 'role' | 'focus' | 'columns' | 'rows' | 'totals' | 'total'> & {
  /** 그 달의 요약. 목록의 그 딜러와 같다 */
  dealer: DealerSum;
  /** 요약과 추이에 있는 칸과 이름표 */
  measures: Cell[];
  /** 제약사마다의 율(bp, 4500 = 45%). 처방이 없는 제약사도 있다. 확정한 달에는 그 달 정산에 쓴 율만 있어 비어 있을 수 있다. 율을 볼 수 없는 역할에게는 칸이 없다 */
  contracts?: { pharmaName: string; receivedRateBp?: number; dealerRateBp?: number }[];
  /** 그 달 정산에 든 거래처. 거래처를 볼 수 없는 역할에게는 칸이 없다 */
  hospitals?: string[];
  /**
   * 보는 달까지(그 달도 든다) 회사에 자료가 있는 최근 여섯 달. 이른 달이 먼저다. 자료가 없는 달은 건너뛰므로 달이 이어지지 않을 수 있고, 비어 있을 수도 있다.
   * 그 달에 이 딜러의 처방이 없으면 0 이다. status 가 draft 인 달의 금액은 바뀔 수 있다. confirmed 인 달은 확정한 금액이다.
   */
  trend: { months: (Sum & { month: string; status: Settlement['status'] })[]; totals: Sum };
};

const until = (signal: AbortSignal | undefined): Ask => (signal ? { signal } : {});

/** 그 달의 딜러 목록. view.dealerId 는 쓰지 않는다. 틀린 달은 month_invalid 를 던진다 */
export const requestDealers = (view: DealersView, signal?: AbortSignal) => request<DealerList>(`/api/dealers/${view.month}`, view, until(signal));
/** 한 딜러의 상세. 그 달에 없는 딜러면 dealer_unknown 을 던진다. 처방이 없는 딜러는 오류가 아니라 빈 줄과 0 이다 */
export const requestDealer = (view: DealersView, signal?: AbortSignal) => request<DealerDetail>(`/api/dealers/${view.month}/${encodeURIComponent(view.dealerId)}`, view, until(signal));
