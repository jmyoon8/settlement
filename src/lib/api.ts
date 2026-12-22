import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';
import type { Place } from './routes.ts';

// 정산과 로그인의 요청이 함께 쓰는 것. axios 는 여기서만 가져온다

/** 화면의 모든 요청이 쓰는 axios. 실패한 답에도 정해진 문장이 있어서 상태 코드로 던지지 않고 우리가 읽는다 */
export const api = axios.create({ timeout: 15_000, validateStatus: () => true });

export type Ask = Pick<AxiosRequestConfig, 'method' | 'data' | 'responseType' | 'signal'>;

let renewing: Promise<AxiosResponse> | undefined;
let renewals = 0;

/**
 * 로그인한 사람으로 묻는다. 액세스 토큰이 끝나 401 이면 한 번 갱신하고 한 번만 다시 묻는다. 또 401 이면 그대로 돌려준다.
 * 함께 401 을 받은 요청은 갱신 하나를 나눠 쓰고, 묻는 사이에 갱신이 끝났으면 다시 묻기만 한다.
 * 쓰기도 같다. 401 은 서버가 아무것도 하기 전에 거절한 것이라 다시 보내도 두 번 쓰이지 않는다.
 */
export async function askAsUser<T>(url: string, ask: Ask = {}): Promise<AxiosResponse<T>> {
  const before = renewals;
  const first = await api.request<T>({ ...ask, url });
  if (first.status !== 401) return first;
  if (before === renewals) {
    renewing ??= api
      .post('/api/session/refresh')
      .then((res) => {
        if (res.status === 204) renewals++;
        return res;
      })
      .finally(() => (renewing = undefined));
    const renewed = await renewing;
    // 로그인이 끝났으면 401, 서버가 잠깐 안 되면 그 까닭을 부른 쪽이 읽는다
    if (renewed.status !== 204) return renewed;
  }
  return api.request<T>({ ...ask, url });
}

/** 응답의 x-viewer 에 적힌 주인과 같은 모양. 지금 화면의 주인이 받은 답인지 견준다 */
export const viewerOf = ({ role, dealerId }: Pick<Place, 'role' | 'dealerId'>) => (role === 'dealer' ? `dealer/${dealerId}` : role);

/** API 가 거절한 까닭. message 는 그대로 보여 줄 문장이고, code 는 화면이 할 일을 가를 때 쓴다(settlement_changed 면 새로 받기). 없으면 둘 다 빈 글자 */
export class ApiError extends Error {
  readonly code: string;
  constructor({ code, message }: { code: string; message: string }) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/** 실패한 답에 API 가 담은 코드와 문장. 없으면 빈 글자 */
export async function errorOf(data: unknown): Promise<{ code: string; message: string }> {
  const body = data instanceof Blob ? await data.text().then(JSON.parse).catch(() => null) : data;
  const { code, message } = (body as { error?: { code?: unknown; message?: unknown } } | null | undefined)?.error ?? {};
  return { code: typeof code === 'string' ? code : '', message: typeof message === 'string' ? message : '' };
}
