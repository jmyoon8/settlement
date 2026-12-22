import axios from 'axios';
import type { View } from './routes.ts';

// 정산과 로그인의 요청이 함께 쓰는 것. axios 는 여기서만 가져온다

/** 화면의 모든 요청이 쓰는 axios. 실패한 답에도 정해진 문장이 있어서 상태 코드로 던지지 않고 우리가 읽는다 */
export const api = axios.create({ timeout: 15_000, validateStatus: () => true });

/** 응답의 x-viewer 에 적힌 주인과 같은 모양. 지금 화면의 주인이 받은 답인지 견준다 */
export const viewerOf = ({ role, dealerId }: Pick<View, 'role' | 'dealerId'>) => (role === 'dealer' ? `dealer/${dealerId}` : role);

/** 실패한 답에 API 가 담은 문장. 없으면 빈 글자 */
export async function messageOf(data: unknown): Promise<string> {
  const body = data instanceof Blob ? await data.text().then(JSON.parse).catch(() => null) : data;
  const message = (body as { error?: { message?: unknown } } | null | undefined)?.error?.message;
  return typeof message === 'string' ? message : '';
}
