import { AppError, errorBody, ERRORS, type ErrorCode } from '../domain/errors.ts';
import type { Account } from '../lib/accounts.ts';
import { isLive } from './logins.ts';
import { tokenIn, verify } from './session.ts';

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** 로그인 쿠키. 둘이라 headers 에 담을 수 없다 */
  cookies?: string[];
}

export type Log = (line: string) => void;

export const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

/** 답을 만들다가 실패하면 정해진 코드와 문장으로만 답한다. 오류 문장에 값을 끼우지 않는다 */
export async function answer(log: Log, make: () => Promise<ApiResponse>): Promise<ApiResponse> {
  try {
    return await make();
  } catch (error) {
    // 운영자 로그에만 문맥을 남긴다 — 응답에는 정해진 문장만 간다
    if (error instanceof AppError) return refuse(error.code, log, error.detail && ` (${JSON.stringify(error.detail)})`);
    return refuse('data_invalid', log, ` ${String(error)}`);
  }
}

function refuse(code: ErrorCode, log: Log, context = ''): ApiResponse {
  log(`[settlement] ${code}${context}`);
  return { status: ERRORS[code].status, headers: jsonHeaders, body: JSON.stringify(errorBody(code)) };
}

/** 답을 HTTP 응답으로 보낸다 */
export async function send(make: (log: Log) => Promise<ApiResponse>): Promise<Response> {
  const { status, headers, body, cookies = [] } = await make((line) => console.error(line));
  // 204 에는 빈 글자도 실을 수 없다
  const response = new Response(body || null, { status, headers });
  for (const cookie of cookies) response.headers.append('set-cookie', cookie);
  return response;
}

/**
 * 로그인한 사람에게만 답한다. 보는 사람은 쿠키의 계정만이 정하고, 요청이 보낸 역할 헤더는 쓰지 않는다.
 * 토큰이 맞아도 로그아웃한 로그인이면 거절한다. 확인하지 못하면(DB 가 안 되면) 살아 있다고 보지 않는다.
 */
export const respond = (request: Request, make: (account: Account, log: Log) => Promise<ApiResponse>): Promise<Response> =>
  send((log) =>
    answer(log, async () => {
      const found = await verify('access', tokenIn(request.headers.get('cookie'), 'access'));
      if (!found || !(await isLive(found.login))) throw new AppError('login_required');
      return make(found.account, log);
    }),
  );
