import { MONEY_FIELDS, totalsOf, type MoneyField, type SettlementView, type VisibleRow } from '../domain/policy.ts';
import type { Role } from '../domain/types.ts';
import { fieldLabel } from './format.ts';
import { COUNT, missedOf } from './summary.ts';

// 가린 정산을 딜러마다, 달마다 묶는다. 화면은 이 값을 그리기만 한다.

/** 묶은 값. 볼 수 있는 칸만 있다. missed 는 지급 기준을 볼 수 있는 역할에게만 있다 */
export type Sum = { count: number; missed?: number } & Partial<Record<MoneyField, number>>;

const sumOf = (view: SettlementView, rows: VisibleRow[]): Sum => ({ count: rows.length, ...(view.fields.includes('thresholdMet') && { missed: missedOf(rows) }), ...totalsOf(rows, view.fields, view.month) });

/** 그 달의 합계와 딜러마다의 값. 처방이 없는 딜러는 0 이다 */
export function sumsOf(view: SettlementView): { total: Sum; of: (dealerId: string) => Sum } {
  const groups = Map.groupBy(view.rows, (r) => r.dealerId);
  return { total: sumOf(view, view.rows), of: (dealerId) => sumOf(view, groups.get(dealerId) ?? []) };
}

/** 묶은 값의 칸과 이름표. 묶은 값에 없는 칸은 이름표도 없다 */
export const measuresOf = (sum: Sum, role: Role): { key: string; label: string }[] => [
  { key: 'count', label: '정산 건수' },
  ...(sum.missed === undefined ? [] : [{ key: 'missed', label: COUNT.missed.label }]),
  ...MONEY_FIELDS.filter((f) => sum[f] !== undefined).map((key) => ({ key, label: fieldLabel(key, role) })),
];

/** 한 딜러의 달마다의 값과 그 합계. 없는 달이 있는 칸은 있는 달만 더한다. now 는 보는 달의 값이고, 한 달도 없을 때 합계의 칸을 정한다 */
export function trendOf(views: SettlementView[], dealerId: string, now: Sum) {
  const totals: Sum = { ...now };
  const keys = ['count', 'missed', ...MONEY_FIELDS] as const;
  for (const key of keys) if (key in totals) totals[key] = 0;
  const months = views.map((view) => {
    const sum = sumOf(view, view.rows.filter((row) => row.dealerId === dealerId));
    for (const key of keys) if (sum[key] !== undefined) totals[key] = (totals[key] ?? 0) + sum[key];
    return { month: view.month, status: view.status, ...sum };
  });
  return { months, totals };
}
