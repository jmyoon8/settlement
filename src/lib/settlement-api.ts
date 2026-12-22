import { ApiError, askAsUser, errorOf, viewerOf, type Ask } from './api.ts';
import type { Place, Role, View } from './routes.ts';

export type Cell = { key: string; label: string };
export type Step = { label: string; result: string; op: string; terms: { label: string; text: string }[] };
export type Row = Record<string, unknown> & { basis: string; steps: Step[] };
type Tile = { key: string; label: string; text: string };
export type Panel = { by: 'dealer' | 'pharma'; key: string; title: string; total: number; bars: { label: string; amount: number }[] };
type Head = {
  month: string;
  status: 'draft' | 'confirmed';
  confirmedAt?: string;
  role: Role;
  /** 그 역할에게 가장 중요한 칸 */
  focus: string;
};
/** 대시보드 API 의 응답. 묶은 값만 있고 줄은 없다 */
export type Dashboard = Head & { count: number; tiles: Tile[]; panels: Panel[]; notice: { amounts: Tile[]; missed?: number } };
/** 정산 API 의 응답. 역할에 맞춰 가린 값만 들어 있다 */
export type Settlement = Head & {
  columns: Cell[];
  rows: Row[];
  totals: Record<string, number>;
  /** 합계가 나온 식과, 그 금액을 이루는 딜러별·제약사별 금액 */
  total: { steps: Step[]; panels: Panel[] };
  /** 그 달에 고르거나 찾을 수 있는 이름. 조건을 걸어도 전체다. 거래처는 볼 수 있는 역할에게만 있다 */
  options: { dealers: { id: string; name: string }[]; pharmas: string[]; hospitals?: string[] };
  notification: string;
  /** 대표가 확정할 수 있는 달에만 있다. 확정할 때 그대로 돌려보낸다. 조건으로 줄인 목록에서도 그 달 전체의 것이다 */
  version?: string;
  /** version 과 함께 있다. 확정하면 정산에 들지 못하는 미확인 처방의 건수이고, 이것도 그 달 전체의 것이다 */
  unverifiedCount?: number;
};
export type Month = { month: string; status: 'draft' | 'confirmed' };
export type Confirmed = { month: string; status: 'confirmed'; confirmedAt: string };

/** 정산 내역의 조건. filter 는 filterQuery 로 만든다 */
export type Query = View & { filter?: string };

/** 조건을 주소 글자로. 글자라서 같은 조건이면 같은 값이고, 화면이 다시 부르지 않는다 */
export const filterQuery = ({ dealers, pharmas, met, q }: { dealers: string[]; pharmas: string[]; met: string; q: string }) =>
  new URLSearchParams([...dealers.map((d) => ['dealer', d]), ...pharmas.map((p) => ['pharma', p]), ...(met ? [['met', met]] : []), ...(q ? [['q', q]] : [])]).toString();

const listUrl = ({ month, filter }: Query, format: 'json' | 'csv') => `/api/settlements/${month}?format=${format}${filter ? `&${filter}` : ''}`;

const until = (signal: AbortSignal | undefined): Ask => (signal ? { signal } : {});

export const requestSettlement = (view: Query, signal?: AbortSignal) => request<Settlement>(listUrl(view, 'json'), view, until(signal));
export const requestDashboard = (view: View, signal?: AbortSignal) => request<Dashboard>(`/api/dashboard/${view.month}`, view, until(signal));
/** 엑셀이 한글을 알아보는 첫 글자(BOM)가 지워지지 않게 글자가 아니라 파일로 받는다 */
export const downloadSettlement = (view: Query, signal?: AbortSignal) => request<Blob>(listUrl(view, 'csv'), view, { responseType: 'blob', ...until(signal) });
/** 고를 수 있는 달. 최근 달이 먼저다 */
export const requestMonths = async (who: Who, signal?: AbortSignal) => (await request<{ months: Month[] }>('/api/months', who, until(signal))).months;
/** 그 달 전체를 확정한다. 되돌릴 수 없다. version 은 화면에 보인 정산 응답의 것이다. 그 뒤에 자료가 바뀌었으면 settlement_changed 를 던진다 */
export const confirmSettlement = (view: View, version: string) => request<Confirmed>(`/api/settlements/${view.month}/confirm`, view, { method: 'post', data: { version } });

type Who = Pick<Place, 'role' | 'dealerId'>;

/** 누가 보는지는 보내지 않는다. 서버가 로그인 쿠키로 정한다. 실패하면 API 가 준 코드와 문장을, 없으면 빈 글자를 담은 ApiError 를 던진다 */
export async function request<T>(url: string, who: Who, ask: Ask): Promise<T> {
  const res = await askAsUser<unknown>(url, { responseType: 'json', ...ask }).catch(() => null);
  const me = viewerOf(who);
  const viewer = res?.headers['x-viewer'];
  const ok = res?.status === 200 || res?.status === 201;
  // 깨진 JSON 은 axios 가 글자 그대로 준다
  if (ok && viewer === me && res.data && typeof res.data === 'object') {
    if (typeof window !== 'undefined') window.sessionStorage.removeItem(LEFT);
    return res.data as T;
  }
  if (res?.status === 401 || (ok && viewer && viewer !== me)) leave();
  throw new ApiError(ok ? { code: '', message: '' } : await errorOf(res?.data));
}

const LEFT = 'settlement-left';

/**
 * 로그인이 끝났거나 다른 탭에서 계정이 바뀌었다. 화면에 남은 것까지 비우게 페이지를 새로 연다(proxy 가 지금 계정의 화면으로 보낸다).
 * 정산을 한 번이라도 다시 받기 전에는 또 보내지 않는다. 서버가 계속 거절해도 화면이 끝없이 새로 열리지 않고 오류를 보인다.
 */
function leave() {
  if (typeof window === 'undefined' || window.sessionStorage.getItem(LEFT)) return;
  window.sessionStorage.setItem(LEFT, '1');
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/login');
}
