import { AppError, errorBody, ERRORS, type ErrorCode } from '../domain/errors.ts';
import { can, type Action } from '../domain/policy.ts';
import type { Account } from '../lib/accounts.ts';
import { isLive } from './logins.ts';
import { tokenIn, verify } from './session.ts';
import { whoseHeader } from './viewer.ts';

export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** 로그인 쿠키. 둘이라 headers 에 담을 수 없다 */
  cookies?: string[];
}

export type Log = (line: string) => void;

export const jsonHeaders = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

/** 로그인한 사람에게 주는 JSON. 누구의 값인지 함께 알린다 */
export const json = (account: Account, body: unknown, status = 200): ApiResponse => ({ status, headers: { ...jsonHeaders, ...whoseHeader(account) }, body: JSON.stringify(body) });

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
 * 로그인했고 이 일(action)을 할 수 있는 역할에게만 답한다. 보는 사람은 쿠키의 계정만이 정하고, 요청이 보낸 역할 헤더는 쓰지 않는다.
 * 토큰이 맞아도 로그아웃한 로그인이면 거절한다. 확인하지 못하면(DB 가 안 되면) 살아 있다고 보지 않는다.
 */
export const respond = (request: Request, action: Action, make: (account: Account, log: Log) => Promise<ApiResponse>): Promise<Response> =>
  send((log) =>
    answer(log, async () => {
      const found = await verify('access', tokenIn(request.headers.get('cookie'), 'access'));
      if (!found || !(await isLive(found.login))) throw new AppError('login_required');
      if (!can(found.account.role, action)) throw new AppError('forbidden', `${found.account.id} ${action}`);
      return make(found.account, log);
    }),
  );

/** 다른 사이트의 화면이 이 브라우저의 쿠키로 보낸 쓰기를 거절한다. 브라우저가 붙이는 Origin 을 우리 주소와 견준다. Origin 이 없으면 브라우저가 아니다(curl) */
export function checkOrigin({ headers, url }: Request) {
  const origin = headers.get('origin');
  // 앞에 다른 서버를 두면 원래 주소는 x-forwarded-host 에 있다. 다른 사이트의 화면은 이 헤더를 붙이지 못한다
  const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? new URL(url).host;
  if (origin !== null && (!URL.canParse(origin) || new URL(origin).host !== host)) throw new AppError('origin_invalid');
}

/** 쓰기 요청의 본문. 보낸 곳을 먼저 보고, 폼으로는 보낼 수 없는 JSON 만 받는다. limit 은 본문의 상한(바이트)이다 */
export async function bodyOf(request: Request, limit = Infinity): Promise<unknown> {
  checkOrigin(request);
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') throw new AppError('json_required');
  try {
    // 알려 준 크기(content-length)를 믿지 않고, 받으면서 세어 넘으면 그만 받는다
    let size = 0;
    const counted = request.body?.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          size += chunk.length;
          if (size > limit) throw new AppError('body_too_large');
          out.enqueue(chunk);
        },
      }),
    );
    return await new Response(counted ?? null).json();
  } catch (error) {
    throw error instanceof AppError ? error : new AppError('body_invalid');
  }
}

/** 본문의 칸. 아는 칸만 있어야 한다. 모르는 칸을 조용히 버리면 보낸 쪽은 저장된 줄 안다 */
export function fieldsOf(body: unknown, known: readonly string[]): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body) || !Object.keys(body).every((key) => known.includes(key))) throw new AppError('body_invalid');
  return body as Record<string, unknown>;
}
