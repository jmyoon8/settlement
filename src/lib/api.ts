import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios';
import type { View } from './routes.ts';

// 정산과 로그인의 요청이 함께 쓰는 것. axios 는 여기서만 가져온다

/** 화면의 모든 요청이 쓰는 axios. 실패한 답에도 정해진 문장이 있어서 상태 코드로 던지지 않고 우리가 읽는다 */
export const api = axios.create({ timeout: 15_000, validateStatus: () => true });

let renewing: Promise<AxiosResponse> | undefined;
let renewals = 0;

/**
 * 로그인한 사람의 것을 받는다. 액세스 토큰이 끝나 401 이면 한 번 갱신하고 한 번만 다시 묻는다. 또 401 이면 그대로 돌려준다.
 * 함께 401 을 받은 요청은 갱신 하나를 나눠 쓰고, 묻는 사이에 갱신이 끝났으면 다시 묻기만 한다.
 */
export async function getAsUser<T>(url: string, config: AxiosRequestConfig = {}): Promise<AxiosResponse<T>> {
  const before = renewals;
  const first = await api.get<T>(url, config);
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
  return api.get<T>(url, config);
}

/** 응답의 x-viewer 에 적힌 주인과 같은 모양. 지금 화면의 주인이 받은 답인지 견준다 */
export const viewerOf = ({ role, dealerId }: Pick<View, 'role' | 'dealerId'>) => (role === 'dealer' ? `dealer/${dealerId}` : role);

/** 실패한 답에 API 가 담은 문장. 없으면 빈 글자 */
export async function messageOf(data: unknown): Promise<string> {
  const body = data instanceof Blob ? await data.text().then(JSON.parse).catch(() => null) : data;
  const message = (body as { error?: { message?: unknown } } | null | undefined)?.error?.message;
  return typeof message === 'string' ? message : '';
}
