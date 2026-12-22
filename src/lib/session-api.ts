import { api } from './settlement-api.ts';

/** 로그인한다. 성공하면 처음 열 주소를, 실패하면 API 가 준 문장(없으면 빈 글자)을 돌려준다 */
export async function login(id: string, password: string): Promise<{ home: string } | { error: string }> {
  const res = await api.post('/api/session', { id, password }).catch(() => null);
  if (res?.status === 200 && typeof res.data?.home === 'string') return { home: res.data.home };
  return { error: typeof res?.data?.error?.message === 'string' ? res.data.error.message : '' };
}

/** 로그인한 사람의 이름. 받지 못했거나 그사이 계정이 바뀌었으면 null */
export async function myName(viewer: string, signal: AbortSignal): Promise<string | null> {
  const res = await api.get('/api/session', { signal }).catch(() => null);
  return res?.status === 200 && res.headers['x-viewer'] === viewer && typeof res.data?.name === 'string' ? res.data.name : null;
}

/** 로그아웃한다. 실패해도 로그인 화면으로 보내면 되므로 던지지 않는다 */
export const logout = () => api.delete('/api/session').catch(() => null);
