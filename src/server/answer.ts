import { AppError, errorBody, ERRORS, type ErrorCode } from '../domain/errors.ts';
import type { Account } from '../lib/accounts.ts';
import { accountFromCookie } from './session.ts';

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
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

/** 로그인한 사람에게만 답한다. 보는 사람은 쿠키의 계정만이 정하고, 요청이 보낸 역할 헤더는 쓰지 않는다 */
export async function respond(request: Request, make: (account: Account, log: Log) => Promise<ApiResponse>): Promise<Response> {
  const log: Log = (line) => console.error(line);
  const account = accountFromCookie(request.headers.get('cookie'));
  const { status, headers, body } = account ? await make(account, log) : refuse('login_required', log);
  return new Response(body, { status, headers });
}
