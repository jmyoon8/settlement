import { AppError } from '../domain/errors.ts';
import { contractsAt, dealersAt } from '../domain/dealers.ts';
import { project, projectPart, visibleFields } from '../domain/policy.ts';
import { isMonth } from '../domain/settle.ts';
import type { Dataset } from '../domain/types.ts';
import { measuresOf, sumsOf, trendOf } from '../views/dealers.ts';
import { fieldLabel } from '../views/format.ts';
import { focusOf } from '../views/summary.ts';
import { answer, jsonHeaders, type ApiResponse, type Log } from './answer.ts';
import { headOf, tableOf } from './api.ts';
import { settleOnce, type Recent } from './store.ts';
import { checkDealer, viewerOf, whoseHeader, type ViewerHeaders } from './viewer.ts';

// 역할은 route 의 respond 가 먼저 본다(readDealers). 그래서 딜러와 처방 담당은 없는 딜러를 물어도 있는 딜러와 똑같이 거절된다

const silent: Log = () => {};

/** `GET /api/dealers/:month` — 그 달의 딜러마다의 값. 처방이 없는 딜러도 0 으로 나온다 */
export function getDealers({ month, headers }: { month: string; headers: ViewerHeaders }, load: (month: string) => Promise<Dataset>, log = silent): Promise<ApiResponse> {
  return answer(log, async () => {
    if (!isMonth(month)) throw new AppError('month_invalid');
    const data = await load(month);
    const viewer = viewerOf(headers, data, month);
    const settlement = settleOnce(data, month);
    const view = project(settlement, viewer);
    const { total, of } = sumsOf(view);
    const body = {
      ...headOf(view),
      focus: focusOf(view.role),
      columns: [{ key: 'dealerName', label: fieldLabel('dealerName', view.role) }, ...measuresOf(total, view.role)],
      dealers: dealersAt(data, settlement).map((d) => ({ ...projectPart(d, view.role), ...of(d.dealerId) })),
      totals: total,
    };
    return { status: 200, headers: { ...jsonHeaders, ...whoseHeader(viewer) }, body: JSON.stringify(body) };
  });
}

/** `GET /api/dealers/:month/:id` — 한 딜러의 요약, 정산 줄, 계약한 율, 최근 달의 추이 */
export function getDealer({ month, dealerId, headers }: { month: string; dealerId: string; headers: ViewerHeaders }, load: (month: string) => Promise<Recent>, log = silent): Promise<ApiResponse> {
  return answer(log, async () => {
    if (!isMonth(month)) throw new AppError('month_invalid');
    const { data, recent } = await load(month);
    const viewer = viewerOf(headers, data, month);
    checkDealer(dealerId, data, month);
    const settlement = settleOnce(data, month);
    const view = project({ ...settlement, rows: settlement.rows.filter((r) => r.dealerId === dealerId) }, viewer);
    const sum = sumsOf(project(settlement, viewer)).of(dealerId);
    const trend = trendOf(recent.map((r) => project(settleOnce(r.data, r.month), viewer)), dealerId, sum);
    const sees = visibleFields(view.role);
    const body = {
      ...tableOf(view, true),
      dealer: { ...projectPart(dealersAt(data, settlement).find((d) => d.dealerId === dealerId)!, view.role), ...sum },
      measures: measuresOf(trend.totals, view.role),
      ...(sees.includes('dealerRateBp') && { contracts: contractsAt(data, settlement, dealerId).map((c) => projectPart(c, view.role)) }),
      ...(sees.includes('hospitals') && { hospitals: [...new Set(view.rows.flatMap((r) => r.hospitals ?? []))] }),
      trend,
    };
    return { status: 200, headers: { ...jsonHeaders, ...whoseHeader(viewer) }, body: JSON.stringify(body) };
  });
}
