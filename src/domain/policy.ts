import { AppError } from './errors.ts';
import { ROLES, type AccountRole, type Role, type Settlement, type SettlementRow, type Viewer } from './types.ts';

type Field = keyof SettlementRow;

/** 로그인한 역할이 할 수 있는 일. 여기 없으면 못 한다. 정산의 어느 칸이 보이는지는 아래 FIELD_POLICY 가 정한다 */
const ALLOWED = {
  readMe: [...ROLES, 'prescriber'],
  readMonths: [...ROLES, 'prescriber'],
  readSettlement: ROLES,
  readDealers: ['owner', 'accountant', 'viewer'],
  confirmMonth: ['owner'],
  readPrescriptions: ['prescriber', 'owner'],
  writePrescriptions: ['prescriber'],
} as const satisfies Record<string, readonly AccountRole[]>;
export type Action = keyof typeof ALLOWED;

export const can = (role: AccountRole, action: Action): boolean => (ALLOWED[action] as readonly AccountRole[]).includes(role);

/**
 * 역할마다 볼 수 있는 칸 — 허용 목록이다. 표에 `true` 로 적힌 칸만 나가고, 나머지는 모두 숨는다.
 * 타입이 `SettlementRow` 의 모든 칸을 요구해서 계산에 칸을 더하면 여기서 컴파일이 깨지고(빠뜨릴 수 없다),
 * 계산이 타입 밖의 칸을 실제로 실어 보내도 `project` 가 표에 없는 칸을 버린다.
 *
 * 공개 규칙: 대표 — 모두 · 정산 담당 — 회사 몫만 빼고 모두 · 보기 전용 — 딜러에게 줄 돈만 ·
 * 딜러 — 자기 줄과 자기 수수료율만(다른 딜러의 이름·거래처 X, 회사가 남기는 것 X).
 * 규칙에 적히지 않은 칸은 좁게 열었다(README 「정한 것」).
 */
const FIELD_POLICY: { readonly [F in Field]: Readonly<Record<Role, boolean>> } = {
  dealerId: { owner: true, accountant: true, viewer: true, dealer: true },
  dealerName: { owner: true, accountant: true, viewer: true, dealer: true },
  pharmaName: { owner: true, accountant: true, viewer: true, dealer: true },
  hospitals: { owner: true, accountant: true, viewer: false, dealer: true },
  prescriptionAmount: { owner: true, accountant: true, viewer: false, dealer: true },
  excludedAmount: { owner: true, accountant: true, viewer: false, dealer: true },
  minimumAmount: { owner: true, accountant: true, viewer: false, dealer: true },
  excludedHospitals: { owner: true, accountant: true, viewer: false, dealer: true },
  thresholdMet: { owner: true, accountant: true, viewer: false, dealer: true },
  receivedRateBp: { owner: true, accountant: true, viewer: false, dealer: false },
  received: { owner: true, accountant: true, viewer: false, dealer: false },
  dealerRateBp: { owner: true, accountant: true, viewer: false, dealer: true },
  payout: { owner: true, accountant: true, viewer: true, dealer: true },
  companyMargin: { owner: true, accountant: false, viewer: false, dealer: false },
};

const POLICY_FIELDS = Object.keys(FIELD_POLICY) as Field[];

export const visibleFields = (role: Role): Field[] => POLICY_FIELDS.filter((f) => FIELD_POLICY[f][role]);

/** 계산 근거에만 쓰는 칸. 줄에는 싣지만 표와 CSV 의 칸으로 늘어놓지 않는다 */
const BASIS_ONLY: readonly Field[] = ['minimumAmount', 'excludedHospitals'];
/** 없는 달이 있는 칸. 보이는 줄에 하나도 없으면 칸도 없다 */
const SOMETIMES: readonly Field[] = ['excludedAmount', ...BASIS_ONLY];

/** 보는 사람에게 나가는 한 줄 — 볼 수 있는 칸만 있다 */
export type VisibleRow = Partial<SettlementRow>;

export const MONEY_FIELDS = ['prescriptionAmount', 'excludedAmount', 'received', 'payout', 'companyMargin'] as const satisfies readonly Field[];
export type MoneyField = (typeof MONEY_FIELDS)[number];

export interface SettlementView {
  month: string;
  status: Settlement['status'];
  confirmedAt?: string;
  role: Role;
  /** 표와 CSV 의 칸. 줄에는 계산 근거에만 쓰는 칸이 더 있을 수 있다 */
  fields: Field[];
  rows: VisibleRow[];
  /** 볼 수 있는 돈 칸만 합친다 — 숨긴 칸의 합계는 만들지도 않는다 */
  totals: Partial<Record<MoneyField, number>>;
}

/**
 * 정산을 보는 사람의 몫으로 가린다. 이 뒤의 모든 출력(JSON·근거 문장·CSV·알림)은 이 결과만 받는다 —
 * 가리기 전 정산을 출력 쪽에 넘기는 길이 없어서, 숨긴 값은 어떤 출력에도 실릴 수 없다.
 */
export function project(settlement: Settlement, viewer: Viewer): SettlementView {
  const mine = viewer.role === 'dealer' ? settlement.rows.filter((r) => r.dealerId === viewer.dealerId) : settlement.rows;
  const allowed = visibleFields(viewer.role).filter((f) => !SOMETIMES.includes(f) || mine.some((r) => r[f] !== undefined));
  const fields = allowed.filter((f) => !BASIS_ONLY.includes(f));
  const rows = mine.map((row) => pick(row, allowed));
  return {
    month: settlement.month,
    status: settlement.status,
    ...(settlement.confirmedAt ? { confirmedAt: settlement.confirmedAt } : {}),
    role: viewer.role,
    fields,
    rows,
    totals: totalsOf(rows, fields, settlement.month),
  };
}

/** 가린 줄의 돈 칸을 더한다. 볼 수 있는 칸(fields)만 더한다 */
export function totalsOf(rows: readonly VisibleRow[], fields: readonly Field[], month: string): SettlementView['totals'] {
  const totals: SettlementView['totals'] = {};
  for (const field of MONEY_FIELDS) {
    if (!fields.includes(field)) continue;
    totals[field] = rows.reduce((sum, r) => {
      const value = r[field];
      // 확정 사본이 상해 금액이 빠졌으면 0원으로 세지 않고 멈춘다
      if (value === undefined || !Number.isSafeInteger(value)) throw new AppError('data_invalid', `${month} ${field}`);
      if (!Number.isSafeInteger(sum + value)) throw new AppError('data_invalid', `${month} ${field} sum`);
      return sum + value;
    }, 0);
  }
  return totals;
}

/** 정산 줄이 아닌 곳에서 온 같은 칸(명단의 이름, 계약한 율)도 같은 표로 가린다 */
export const projectPart = (part: Partial<SettlementRow>, role: Role): VisibleRow => pick(part, visibleFields(role).filter((f) => f in part));

/** 허용한 칸만 새 객체에 옮긴다 — 원본에 표 밖의 칸이 있어도 따라오지 않는다 */
function pick(row: Partial<SettlementRow>, fields: readonly Field[]): VisibleRow {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = row[field];
    out[field] = Array.isArray(value) ? [...value] : value;
  }
  return out as VisibleRow; // as: 위에서 SettlementRow 의 칸 이름으로만 채웠다
}
