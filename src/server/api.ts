import { AppError, errorBody, ERRORS, type ErrorCode } from '../domain/errors.ts';
import { project, visibleFields, type SettlementView } from '../domain/policy.ts';
import { isMonth } from '../domain/settle.ts';
import { ROLES, type Dataset, type Role, type Settlement, type Viewer } from '../domain/types.ts';
import type { Account } from '../lib/accounts.ts';
import { basisSentence, basisSteps } from '../views/basis.ts';
import { toCsv } from '../views/csv.ts';
import { fieldLabel } from '../views/format.ts';
import { settleOnce } from './store.ts';
import { notificationText } from '../views/notify.ts';
import { dashboardOf, focusOf, totalOf } from '../views/summary.ts';

export interface ApiRequest {
  month: string;
  format?: string | null;
  /** 볼 딜러들. 보는 사람을 정하지는 않는다. 딜러 본인에게는 쓰지 않는다 */
  dealer?: string | readonly string[] | null | undefined;
  /** 볼 제약사 이름들. 확정 사본에는 제약사 ID 가 없어 이름으로 고른다 */
  pharma?: readonly string[] | undefined;
  /** 지급 기준: yes 충족, no 미충족 */
  met?: string | null | undefined;
  /** 찾을 글자. 빈칸으로 나누면 모두 들어 있는 줄만 남는다 */
  q?: string | null | undefined;
  /** 보는 사람(x-role, x-dealer-id). 요청에서 그대로 온 값이 아니라 로그인한 계정에서 채운 값이다 */
  headers: Record<string, string | undefined>;
}

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/** 보는 사람을 읽고 검사한다. 계정 자료가 잘못됐어도 모르는 역할에는 아무것도 내보내지 않는다 */
function viewerOf(headers: ApiRequest['headers'], data: Dataset, month: string): Viewer {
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

function checkDealer(dealerId: string, data: Dataset, month: string) {
  const known = data.dealers.some((d) => d.id === dealerId) || data.confirmed[month]?.rows.some((r) => r.dealerId === dealerId);
  if (!known) throw new AppError('dealer_unknown', dealerId);
}

const listOf = (value: string | readonly string[] | null | undefined): string[] => [...new Set([value ?? []].flat().filter(Boolean))];
const wordsOf = (q: string | null | undefined) => plain(q ?? '').split(/\s+/).filter(Boolean);
/** 딜러 말고 다른 조건으로 줄였는지. 그 역할에게 쓰지 않는 조건은 세지 않는다 */
const isFiltered = ({ pharma, met, q }: ApiRequest, role: Role) => !!(listOf(pharma).length || wordsOf(q).length || (met && visibleFields(role).includes('thresholdMet')));

/**
 * 조건에 맞는 줄만 남긴다. 같은 칸에 여럿이면 「또는」, 다른 칸끼리는 「그리고」다. 가리기 전에 줄여야 합계도 남은 줄의 합이 된다.
 * 그 역할이 볼 수 있는 칸으로만 거른다. 못 보는 칸으로도 거르면, 줄이 나오는지만 보고 숨긴 값을 알아낼 수 있다.
 */
function narrow(settlement: Settlement, role: Role, dealers: string[], { pharma, met, q }: Pick<ApiRequest, 'pharma' | 'met' | 'q'>): Settlement {
  const seen = visibleFields(role);
  const pharmas = listOf(pharma);
  const words = wordsOf(q);
  const texts = (['dealerName', 'pharmaName', 'hospitals'] as const).filter((f) => seen.includes(f));
  const rows = settlement.rows.filter((row) => {
    if (dealers.length && !dealers.includes(row.dealerId)) return false;
    if (pharmas.length && !pharmas.includes(row.pharmaName)) return false;
    if (met && seen.includes('thresholdMet') && met !== (row.thresholdMet ? 'yes' : 'no')) return false;
    const text = plain(texts.flatMap((f) => row[f]).join('\n'));
    return words.every((word) => text.includes(word));
  });
  return { ...settlement, rows };
}
const plain = (text: string) => text.normalize('NFC').toLowerCase();

const headOf = (view: SettlementView) => ({
  month: view.month,
  status: view.status,
  ...(view.confirmedAt ? { confirmedAt: view.confirmedAt } : {}),
  role: view.role,
});

/** 고르거나 찾을 수 있는 이름들. 가린 결과에서만 뽑고, 거래처를 못 보는 역할에게는 그 칸도 없다 */
function optionsOf({ rows, fields }: SettlementView) {
  const dealers = new Map(rows.map((r) => [r.dealerId, r.dealerName]));
  return { dealers: [...dealers].map(([id, name]) => ({ id, name })), pharmas: [...new Set(rows.map((r) => r.pharmaName))], ...(fields.includes('hospitals') && { hospitals: [...new Set(rows.flatMap((r) => r.hospitals ?? []))] }) };
}

/** 정산 내역의 JSON 몸통 — 가린 결과(`SettlementView`)에서만 만든다 */
export function viewJson(view: SettlementView, narrowed = false, whole = view) {
  return {
    ...headOf(view),
    focus: focusOf(view.role),
    columns: view.fields.map((key) => ({ key, label: fieldLabel(key, view.role) })),
    rows: view.rows.map((row) => ({ ...row, basis: basisSentence(row, view.role), steps: basisSteps(row, view.role) })),
    totals: view.totals,
    total: totalOf(view, narrowed),
    options: optionsOf(whole),
    // 알림은 그 달 전체의 소식이다. 찾은 줄이 없다고 「처방이 없습니다」라고 하지 않는다
    notification: notificationText(whole),
  };
}

/**
 * `GET /api/settlements/:month?format=json|csv` — 한 달 정산을 보는 사람의 몫으로 가려 내보낸다.
 * 실패도 정해진 코드·문장으로만 답한다(오류 문장에 값을 끼우지 않는다). 자료 읽기 실패도 같은 길로 답하려고 `load` 를 여기서 부른다.
 */
export function getSettlement(req: ApiRequest, load: () => Dataset, log: (line: string) => void = () => {}): ApiResponse {
  return answer(log, () => {
    const format = req.format ?? 'json';
    if (format !== 'json' && format !== 'csv') throw new AppError('format_invalid');
    const { view, whole, dealers, who } = see(req, load);
    if (format === 'json') return { status: 200, headers: { ...jsonHeaders, ...who }, body: JSON.stringify(viewJson(view, dealers.length === 1, whole)) };
    return {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="settlement-${view.month}-${view.role}${dealers.map((id) => `-${id}`).join('')}${isFiltered(req, view.role) ? '-filtered' : ''}.csv"`,
        'cache-control': 'no-store',
        ...who,
      },
      body: toCsv(view),
    };
  });
}

/** `GET /api/dashboard/:month` — 같은 정산을 묶은 값만 내보낸다. 줄은 싣지 않는다. 늘 볼 수 있는 전체라서 딜러 조건이 없다 */
export function getDashboard(req: Pick<ApiRequest, 'month' | 'headers'>, load: () => Dataset, log: (line: string) => void = () => {}): ApiResponse {
  return answer(log, () => {
    const { view, who } = see({ month: req.month, headers: req.headers }, load);
    return { status: 200, headers: { ...jsonHeaders, ...who }, body: JSON.stringify({ ...headOf(view), ...dashboardOf(view) }) };
  });
}

/** 한 달 정산을 보는 사람의 몫으로 가린다. 두 API 가 이 길 하나만 쓴다 */
function see(req: ApiRequest, load: () => Dataset) {
  if (!isMonth(req.month)) throw new AppError('month_invalid');
  const data = load();
  const viewer = viewerOf(req.headers, data, req.month);
  const dealers = viewer.role === 'dealer' ? [] : listOf(req.dealer);
  for (const id of dealers) checkDealer(id, data, req.month);
  // 누구의 값인지 함께 알린다. 화면이 옛 계정의 것이면 이 값을 쓰지 않고 새로 연다
  const who = { 'x-viewer': viewer.role === 'dealer' ? `dealer/${viewer.dealerId}` : viewer.role };
  const settlement = settleOnce(data, req.month);
  return { view: project(narrow(settlement, viewer.role, dealers, req), viewer), whole: project(settlement, viewer), dealers, who };
}

/** `GET /api/session` — 화면 위쪽에 보일 내 이름. 딜러는 명단의 자기 이름만 받는다 */
export function getMe({ role, dealerId, name }: Pick<Account, 'role' | 'dealerId' | 'name'>, load: () => Dataset, log: (line: string) => void = () => {}): ApiResponse {
  return answer(log, () => ({
    status: 200,
    headers: { ...jsonHeaders, 'x-viewer': role === 'dealer' ? `dealer/${dealerId}` : role },
    body: JSON.stringify({ name: role === 'dealer' ? (load().dealers.find((d) => d.id === dealerId)?.name ?? name) : name }),
  }));
}

function answer(log: (line: string) => void, make: () => ApiResponse): ApiResponse {
  try {
    return make();
  } catch (error) {
    const code: ErrorCode = error instanceof AppError ? error.code : 'data_invalid';
    // 운영자 로그에만 문맥을 남긴다 — 응답에는 정해진 문장만 간다
    log(`[settlement] ${code}${error instanceof AppError && error.detail ? ` (${JSON.stringify(error.detail)})` : ''}${error instanceof AppError ? '' : ` ${String(error)}`}`);
    return { status: error instanceof AppError ? error.status : 500, headers: jsonHeaders, body: JSON.stringify(errorBody(code)) };
  }
}

/** 정산을 만들기 전에 거절할 때. 나머지 오류와 같은 모양으로 답한다 */
export function refuse(code: ErrorCode, log: (line: string) => void = () => {}): ApiResponse {
  log(`[settlement] ${code}`);
  return { status: ERRORS[code].status, headers: jsonHeaders, body: JSON.stringify(errorBody(code)) };
}

const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
