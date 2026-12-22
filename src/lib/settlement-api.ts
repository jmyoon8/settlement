import axios from 'axios';
import type { Role, View } from './routes.ts';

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
};

/** 화면의 모든 요청이 쓰는 axios. 실패한 답에도 정해진 문장이 있어서 상태 코드로 던지지 않고 우리가 읽는다 */
export const api = axios.create({ timeout: 15_000, validateStatus: () => true });

/** 정산 내역의 조건. filter 는 filterQuery 로 만든다 */
export type Query = View & { filter?: string };

/** 조건을 주소 글자로. 글자라서 같은 조건이면 같은 값이고, 화면이 다시 부르지 않는다 */
export const filterQuery = ({ dealers, pharmas, met, q }: { dealers: string[]; pharmas: string[]; met: string; q: string }) =>
  new URLSearchParams([...dealers.map((d) => ['dealer', d]), ...pharmas.map((p) => ['pharma', p]), ...(met ? [['met', met]] : []), ...(q ? [['q', q]] : [])]).toString();

const listUrl = ({ month, filter }: Query, format: 'json' | 'csv') => `/api/settlements/${month}?format=${format}${filter ? `&${filter}` : ''}`;

export const requestSettlement = (view: Query, signal?: AbortSignal) => request<Settlement>(listUrl(view, 'json'), view, 'json', signal);
export const requestDashboard = (view: View, signal?: AbortSignal) => request<Dashboard>(`/api/dashboard/${view.month}`, view, 'json', signal);
/** 엑셀이 한글을 알아보는 첫 글자(BOM)가 지워지지 않게 글자가 아니라 파일로 받는다 */
export const downloadSettlement = (view: Query, signal?: AbortSignal) => request<Blob>(listUrl(view, 'csv'), view, 'blob', signal);

/** 누가 보는지는 보내지 않는다. 서버가 로그인 쿠키로 정한다. 실패하면 API 가 준 문장을, 문장이 없으면 빈 글자를 담아 던진다 */
async function request<T>(url: string, { role, dealerId }: View, responseType: 'json' | 'blob', signal?: AbortSignal): Promise<T> {
  const res = await api.get<unknown>(url, { responseType, ...(signal && { signal }) }).catch(() => null);
  const me = role === 'dealer' ? `dealer/${dealerId}` : role;
  const viewer = res?.headers['x-viewer'];
  const ok = res?.status === 200;
  // 깨진 JSON 은 axios 가 글자 그대로 준다
  if (ok && viewer === me && res.data && typeof res.data === 'object') {
    if (typeof window !== 'undefined') window.sessionStorage.removeItem(LEFT);
    return res.data as T;
  }
  if (res?.status === 401 || (ok && viewer && viewer !== me)) leave();
  throw new Error(ok ? '' : await messageOf(res?.data));
}

async function messageOf(data: unknown): Promise<string> {
  const body = data instanceof Blob ? await data.text().then(JSON.parse).catch(() => null) : data;
  const message = (body as { error?: { message?: unknown } } | null | undefined)?.error?.message;
  return typeof message === 'string' ? message : '';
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
