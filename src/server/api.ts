import { AppError } from '../domain/errors.ts';
import { can, project, type SettlementView } from '../domain/policy.ts';
import { isMonth } from '../domain/settle.ts';
import type { Dataset } from '../domain/types.ts';
import type { Account } from '../lib/accounts.ts';
import { basisSentence, basisSteps } from '../views/basis.ts';
import { toCsv } from '../views/csv.ts';
import { fieldLabel } from '../views/format.ts';
import { notificationText } from '../views/notify.ts';
import { dashboardOf, focusOf, totalOf } from '../views/summary.ts';
import { answer, fieldsOf, json, jsonHeaders, type ApiResponse, type Log } from './answer.ts';
import { isFiltered, listOf, narrow, type Conditions } from './narrow.ts';
import { confirm, monthVersion, settleOnce } from './store.ts';
import { checkDealer, viewerOf, whoseHeader, type ViewerHeaders } from './viewer.ts';

export interface ApiRequest extends Conditions {
  month: string;
  format?: string | null;
  /** 볼 딜러들. 보는 사람을 정하지는 않는다. 딜러 본인에게는 쓰지 않는다 */
  dealer?: string | readonly string[] | null | undefined;
  headers: ViewerHeaders;
}

/** 그 달의 자료를 읽는 일. 읽다가 난 오류도 정해진 문장으로 답하려고 함수로 받아 안에서 부른다 */
type Load = (month: string) => Dataset | Promise<Dataset>;

const silent: Log = () => {};

/** `GET /api/settlements/:month?format=json|csv` — 한 달 정산을 보는 사람의 몫으로 가려 내보낸다 */
export function getSettlement(req: ApiRequest, load: Load, log = silent): Promise<ApiResponse> {
  return answer(log, async () => {
    const format = req.format ?? 'json';
    if (format !== 'json' && format !== 'csv') throw new AppError('format_invalid');
    const { view, whole, dealers, whose, data } = await see(req, load);
    if (format === 'json') {
      // 확정할 수 있는 사람에게만, 지금 확정할 수 있는 달일 때만 준다. 조건으로 줄인 목록에서도 그 달 전체의 판과 미확인 처방의 건수다
      const confirming = can(view.role, 'confirmMonth') && whole.status === 'draft' && whole.rows.length > 0 && { version: monthVersion(data), unverifiedCount: data.prescriptions.filter((p) => p.month === view.month && !p.verified).length };
      return { status: 200, headers: { ...jsonHeaders, ...whose }, body: JSON.stringify({ ...viewJson(view, dealers.length === 1, whole), ...confirming }) };
    }
    return {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="settlement-${view.month}-${view.role}${dealers.map((id) => `-${id}`).join('')}${isFiltered(req, view.role) ? '-filtered' : ''}.csv"`,
        'cache-control': 'no-store',
        ...whose,
      },
      body: toCsv(view),
    };
  });
}

/** `GET /api/dashboard/:month` — 같은 정산을 묶은 값만 내보낸다. 줄은 싣지 않는다. 늘 볼 수 있는 전체라서 조건이 없다 */
export function getDashboard({ month, headers }: Pick<ApiRequest, 'month' | 'headers'>, load: Load, log = silent): Promise<ApiResponse> {
  return answer(log, async () => {
    const { view, whose } = await see({ month, headers }, load);
    return { status: 200, headers: { ...jsonHeaders, ...whose }, body: JSON.stringify({ ...headOf(view), ...dashboardOf(view) }) };
  });
}

/** `POST /api/settlements/:month/confirm` — 화면에서 본 자료 그대로일 때만 그 달을 확정한다. 되돌리는 기능은 없다 */
export async function postConfirm(month: string, body: unknown, account: Account, now = new Date()): Promise<ApiResponse> {
  const { version } = fieldsOf(body, ['version']);
  if (typeof version !== 'string' || !version) throw new AppError('body_invalid');
  await confirm(month, now, undefined, version);
  return json(account, { month, status: 'confirmed', confirmedAt: now.toISOString() });
}

/** `GET /api/session` — 화면 위쪽에 보일 내 이름. 딜러는 명단의 자기 이름만 받는다 */
export function getMe({ role, dealerId, name }: Pick<Account, 'role' | 'dealerId' | 'name'>, nameOf: (dealerId: string) => Promise<string | undefined>, log = silent): Promise<ApiResponse> {
  return answer(log, async () => ({
    status: 200,
    headers: { ...jsonHeaders, ...whoseHeader({ role, dealerId }) },
    body: JSON.stringify({ name: role === 'dealer' ? ((await nameOf(dealerId)) ?? name) : name }),
  }));
}

/** 한 달 정산을 보는 사람의 몫으로 가린다. 두 API 가 이 길 하나만 쓴다 */
async function see(req: ApiRequest, load: Load) {
  if (!isMonth(req.month)) throw new AppError('month_invalid');
  const data = await load(req.month);
  const viewer = viewerOf(req.headers, data, req.month);
  const dealers = viewer.role === 'dealer' ? [] : listOf(req.dealer);
  for (const id of dealers) checkDealer(id, data, req.month);
  const settlement = settleOnce(data, req.month);
  return { view: project(narrow(settlement, viewer.role, dealers, req), viewer), whole: project(settlement, viewer), dealers, whose: whoseHeader(viewer), data };
}

export const headOf = (view: SettlementView) => ({
  month: view.month,
  status: view.status,
  ...(view.confirmedAt ? { confirmedAt: view.confirmedAt } : {}),
  role: view.role,
});

/** 정산 내역의 줄과 합계 — 가린 결과(`SettlementView`)에서만 만든다 */
export function tableOf(view: SettlementView, narrowed: boolean) {
  return {
    ...headOf(view),
    focus: focusOf(view.role),
    columns: view.fields.map((key) => ({ key, label: fieldLabel(key, view.role) })),
    rows: view.rows.map((row) => ({ ...row, basis: basisSentence(row, view.role), steps: basisSteps(row, view.role) })),
    totals: view.totals,
    total: totalOf(view, narrowed),
  };
}

/** 정산 내역의 JSON 몸통 */
export function viewJson(view: SettlementView, narrowed = false, whole = view) {
  return {
    ...tableOf(view, narrowed),
    options: optionsOf(whole),
    // 알림은 그 달 전체의 소식이다. 찾은 줄이 없다고 「처방이 없습니다」라고 하지 않는다
    notification: notificationText(whole),
  };
}

/** 고르거나 찾을 수 있는 이름들. 가린 결과에서만 뽑고, 거래처를 못 보는 역할에게는 그 칸도 없다 */
function optionsOf({ rows, fields }: SettlementView) {
  const dealers = new Map(rows.map((r) => [r.dealerId, r.dealerName]));
  return { dealers: [...dealers].map(([id, name]) => ({ id, name })), pharmas: [...new Set(rows.map((r) => r.pharmaName))], ...(fields.includes('hospitals') && { hospitals: [...new Set(rows.flatMap((r) => r.hospitals ?? []))] }) };
}
