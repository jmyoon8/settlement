import type { VisibleRow } from '../domain/policy.ts';
import type { Role } from '../domain/types.ts';
import { fieldLabel, percent, won } from './format.ts';

/** 계산 한 단계. 화면은 이것을 영수증처럼 그리고, CSV 는 아래 문장으로 쓴다 */
export interface BasisStep {
  label: string;
  result: string;
  op: '×' | '−';
  /** 계산에 쓴 값. 재료 칸을 못 보는 역할이면 비어 있다 */
  terms: { label: string; text: string }[];
}

/**
 * 한 줄의 계산 근거. 가린 줄(`VisibleRow`)만 받아서, 그 줄에 있는 칸으로만 단계를 만든다 —
 * 숨긴 칸은 이 함수가 받지도 않으니 근거에 나올 수 없다. 지급 기준을 못 채운 줄은 계산할 것이 없어 비어 있다.
 */
export function basisSteps(row: VisibleRow, role: Role): BasisStep[] {
  if (row.thresholdMet === false) return [];
  const rated = (rateField: 'receivedRateBp' | 'dealerRateBp') => {
    const rate = row[rateField];
    if (row.prescriptionAmount === undefined || rate === undefined) return [];
    return [{ label: fieldLabel('prescriptionAmount', role), text: won(row.prescriptionAmount) }, { label: fieldLabel(rateField, role), text: percent(rate) }];
  };
  const steps: BasisStep[] = [];
  const excluded = excludedOf(row, role);
  if (excluded) steps.push({ label: excluded.label, result: excluded.result, op: '−', terms: [{ label: excluded.why, text: excluded.places }] });
  const add = (field: 'received' | 'payout' | 'companyMargin', op: BasisStep['op'], terms: BasisStep['terms']) => {
    const amount = row[field];
    if (amount !== undefined) steps.push({ label: fieldLabel(field, role), result: won(amount), op, terms });
  };
  add('received', '×', rated('receivedRateBp'));
  add('payout', '×', rated('dealerRateBp'));
  if (row.received !== undefined && row.payout !== undefined)
    add('companyMargin', '−', [{ label: fieldLabel('received', role), text: won(row.received) }, { label: fieldLabel('payout', role), text: won(row.payout) }]);
  return steps;
}

/** 최소 정산 금액에 못 미쳐 제외한 것. 딜러 한 줄의 금액과 거래처 수만 말한다. 거래처 전체의 합계를 말하면 다른 딜러의 금액이 비친다 */
function excludedOf(row: VisibleRow, role: Role) {
  if (row.excludedAmount === undefined || row.minimumAmount === undefined || !row.excludedHospitals) return null;
  return { label: fieldLabel('excludedAmount', role), result: won(row.excludedAmount), why: `${fieldLabel('minimumAmount', role)} ${won(row.minimumAmount)} 미만인 거래처`, places: `${row.excludedHospitals.length}곳` };
}

/** 같은 단계를 한 줄 글로 */
export function basisSentence(row: VisibleRow, role: Role): string {
  const excluded = excludedOf(row, role);
  const first = excluded ? [`${excluded.why} ${excluded.places}, ${excluded.label} ${excluded.result}`] : [];
  // 기준 금액과 회사 전체 처방 합계는 어느 역할에도 싣지 않는다 — 다른 딜러의 실적이 비친다
  if (row.thresholdMet === false) return [...first, `${row.pharmaName ?? '이 제약사'}의 해당 월 지급 기준을 충족하지 못해 지급액이 0원입니다.`].join('. ');
  const parts = basisSteps(row, role).slice(first.length).map(({ label, result, op, terms }) => {
    // 뺄셈의 두 금액은 바로 앞 문장에 이미 나왔다
    const left = terms.map((t) => (op === '×' ? `${t.label} ${t.text}` : t.label)).join(` ${op} `);
    return `${left && `${left} = `}${label} ${result}`;
  });
  return `${[...first, ...parts, '1원 미만은 버립니다'].join('. ')}.`;
}
