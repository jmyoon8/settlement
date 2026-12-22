import { MONEY_FIELDS, type MoneyField, type SettlementView, type VisibleRow } from '../domain/policy.ts';
import type { Role } from '../domain/types.ts';
import type { BasisStep } from './basis.ts';
import { fieldLabel, won } from './format.ts';

// 가린 결과를 묶어 대시보드, 합계 상세, 알림의 값으로 만든다. 화면은 이 값을 그리기만 한다.
// 못 보는 칸은 묶을 재료부터 없어서 타일도 막대도 생기지 않는다.

export interface Tile {
  key: string;
  label: string;
  text: string;
}
export interface Panel {
  by: By;
  key: MoneyField;
  title: string;
  total: number;
  bars: { label: string; amount: number }[];
}
type By = 'dealer' | 'pharma';
type Count = 'missed' | 'paidDealers';
type Plan = { tiles: [MoneyField, ...(MoneyField | Count)[]]; panels: [By, MoneyField][]; narrowed?: [By, MoneyField][] };

/** 역할마다 대시보드가 답하는 질문이 다르다. 첫 타일이 그 역할에게 가장 중요한 금액이다 */
const PLAN: Record<Role, Plan> = {
  // 회사에 얼마가 남고, 누구와 어디에서 남는가
  owner: {
    tiles: ['companyMargin', 'received', 'payout', 'prescriptionAmount'],
    panels: [['dealer', 'companyMargin'], ['pharma', 'companyMargin']],
    narrowed: [['pharma', 'companyMargin'], ['pharma', 'received']],
  },
  // 어디서 받아 누구에게 주는가
  accountant: {
    tiles: ['payout', 'received', 'missed'],
    panels: [['dealer', 'payout'], ['pharma', 'received']],
    narrowed: [['pharma', 'payout'], ['pharma', 'received']],
  },
  // 누구에게 얼마를 주는가
  viewer: {
    tiles: ['payout', 'paidDealers'],
    panels: [['dealer', 'payout'], ['pharma', 'payout']],
    narrowed: [['pharma', 'payout']],
  },
  // 얼마를 받고, 어디에서 받는가
  dealer: {
    tiles: ['payout', 'prescriptionAmount', 'missed'],
    panels: [['pharma', 'payout'], ['pharma', 'prescriptionAmount']],
  },
};

/** 그 역할에게 가장 중요한 금액. 표와 근거에서 강조한다 */
export const focusOf = (role: Role) => PLAN[role].tiles[0];

export const missedOf = (rows: VisibleRow[]) => rows.filter((r) => r.thresholdMet === false).length;
export const COUNT: Record<Count, { label: string; text: (rows: VisibleRow[]) => string }> = {
  missed: { label: '지급 기준 미충족', text: (rows) => `${missedOf(rows)}건` },
  paidDealers: { label: '지급 대상 딜러', text: (rows) => `${new Set(rows.filter((r) => Number(r.payout) > 0).map((r) => r.dealerId)).size}명` },
};
const isCount = (key: string): key is Count => key in COUNT;

const amounts = ({ role, totals }: SettlementView, keys: readonly MoneyField[]): Tile[] =>
  keys.flatMap((key) => {
    const total = totals[key];
    return total === undefined ? [] : [{ key, label: fieldLabel(key, role), text: won(total) }];
  });

/** 대시보드와 알림의 값 */
export function dashboardOf(view: SettlementView) {
  return {
    count: view.rows.length,
    focus: focusOf(view.role),
    tiles: PLAN[view.role].tiles.flatMap((key) => (isCount(key) ? [{ key, label: COUNT[key].label, text: COUNT[key].text(view.rows) }] : amounts(view, [key]))),
    panels: panelsOf(view, PLAN[view.role].panels),
    // 지급 기준을 못 보는 역할에게는 건수를 0 이라고 말하지 않고 칸을 뺀다
    notice: { amounts: amounts(view, ['received', 'payout', 'companyMargin']), ...(view.fields.includes('thresholdMet') && { missed: missedOf(view.rows) }) },
  };
}

/** 합계 상세의 값: 합계가 나온 식과, 그 금액을 이루는 딜러별·제약사별 금액. 한 딜러로 좁히면 딜러별은 하나뿐이라 제약사별로 묶는다 */
export function totalOf(view: SettlementView, narrowed: boolean) {
  const plan = PLAN[view.role];
  return { steps: totalSteps(view), panels: panelsOf(view, (narrowed && plan.narrowed) || plan.panels) };
}

/** 그 역할의 합계 칸을 하나씩 보이고 가장 중요한 금액으로 끝낸다 */
function totalSteps(view: SettlementView): BasisStep[] {
  const { role, rows, fields } = view;
  const focus = focusOf(role);
  // 지급 기준을 볼 수 있는 역할에게만, 금액이 몇 건에서 나왔는지 알린다
  const met = fields.includes('thresholdMet') ? [{ label: `${fieldLabel('thresholdMet', role)} 충족`, text: `${rows.filter((r) => r.thresholdMet === true).length}건` }] : [];
  const terms = (key: string) => (key === 'prescriptionAmount' || key === 'excludedAmount' ? [] : key === 'companyMargin' ? amounts(view, ['received', 'payout']).map(({ label, text }) => ({ label, text })) : met);
  return amounts(view, [...MONEY_FIELDS.filter((f) => f !== focus), focus]).map(({ key, label, text }) => ({ label, result: text, op: '−', terms: terms(key) }));
}

const panelsOf = (view: SettlementView, plan: [By, MoneyField][]): Panel[] =>
  plan.flatMap(([by, key]) => {
    const total = view.totals[key];
    // 「딜러별 딜러 지급액」처럼 말이 겹치지 않게 앞말을 뺀다
    return total === undefined ? [] : [{ by, key, title: `${by === 'dealer' ? '딜러' : '제약사'}별 ${fieldLabel(key, view.role).replace('딜러 ', '')}`, total, bars: group(view.rows, by, key) }];
  });

/** 큰 금액부터. 이름이 같은 딜러가 있을 수 있어 딜러는 ID 로 묶는다 */
function group(rows: VisibleRow[], by: By, key: MoneyField) {
  const sums = new Map<string, { label: string; amount: number }>();
  for (const row of rows) {
    const label = String(by === 'dealer' ? row.dealerName : row.pharmaName);
    const id = by === 'dealer' ? String(row.dealerId) : label;
    const sum = sums.get(id) ?? { label, amount: 0 };
    sum.amount += row[key] ?? 0;
    sums.set(id, sum);
  }
  return [...sums.values()].toSorted((a, b) => b.amount - a.amount);
}
