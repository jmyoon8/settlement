// 정산의 원천 자료와 계산 결과의 모양. 금액은 원 단위 정수, 수수료율은 bp(1bp = 0.01%) 정수로만 다룬다 —
// 소수(0.1 + 0.2)로 돈을 셈하면 1원씩 어긋나서다.

/** 정산을 보는 역할 */
export type Role = 'owner' | 'accountant' | 'viewer' | 'dealer';
export const ROLES: readonly Role[] = ['owner', 'accountant', 'viewer', 'dealer'];
/** 로그인하는 역할. 처방 담당은 정산을 볼 수 없어 Role 에 넣지 않는다. 그래서 정산을 가리거나 내보내는 함수에 넘길 수도 없다 */
export type AccountRole = Role | 'prescriber';

/** 보는 사람. 로그인한 계정에서 정해진다(src/server/session.ts) */
export type Viewer = { role: 'owner' | 'accountant' | 'viewer' } | { role: 'dealer'; dealerId: string };

interface Pharma {
  id: string;
  name: string;
  /** 제약사가 회사에 주는 수수료율(bp) */
  receivedRateBp: number;
  /** 회사 전체의 그 달 확인된 처방 합계가 이 금액을 「넘어야」(초과) 제약사가 지급한다 */
  monthlyThreshold: number;
}

interface Dealer {
  id: string;
  name: string;
  kind: 'employee' | 'contractor';
  /** 제약사 ID → 회사가 이 딜러에게 주는 수수료율(bp) */
  rates: Record<string, number>;
}

export interface Prescription {
  id: string;
  /** YYYY-MM */
  month: string;
  dealerId: string;
  /** 거래처(병원·약국) */
  hospital: string;
  pharmaId: string;
  amount: number;
  /** 회사가 처방 내역(사진)을 확인했나 — 확인한 처방만 정산에 든다 */
  verified: boolean;
}

/** 제약사별 최소 정산 금액. 한 거래처의 한 달 처방 합계가 이보다 적으면 정산하지 않는다 */
interface Minimum {
  pharmaId: string;
  /** 이 달부터 쓴다(YYYY-MM). 더 늦은 것이 있으면 그것을 쓴다 */
  from: string;
  /** 0원은 최소 금액을 없앤다는 뜻이다 */
  amount: number;
}

/** 딜러 × 제약사 한 줄 — 계산이 내는 모든 칸. 칸을 더하면 `policy.ts` 의 공개 표에도 더해야 컴파일된다 */
export interface SettlementRow {
  dealerId: string;
  dealerName: string;
  pharmaName: string;
  hospitals: string[];
  /** 정산에 든 처방 금액. 최소 정산 금액에 못 미쳐 제외한 것은 들지 않는다 */
  prescriptionAmount: number;
  /** 제외한 처방 금액. 최소 금액이 있는 제약사가 하나라도 있는 달에는 모든 줄에 있고, 없는 달에는 어느 줄에도 없다 */
  excludedAmount?: number;
  /** 제외한 줄에만 있다: 그 제약사의 최소 정산 금액과 제외한 거래처 */
  minimumAmount?: number;
  excludedHospitals?: string[];
  thresholdMet: boolean;
  receivedRateBp: number;
  received: number;
  dealerRateBp: number;
  payout: number;
  companyMargin: number;
}

export interface Settlement {
  month: string;
  status: 'draft' | 'confirmed';
  confirmedAt?: string;
  rows: SettlementRow[];
}

export interface Dataset {
  pharmas: Pharma[];
  dealers: Dealer[];
  prescriptions: Prescription[];
  minimums?: Minimum[];
  /** 확정한 달의 결과 사본 — 확정한 뒤에는 원천 자료가 바뀌어도 이 사본을 내보낸다 */
  confirmed: Record<string, Settlement>;
}
