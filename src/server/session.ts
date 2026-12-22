import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { ACCOUNTS, type Account } from '../lib/accounts.ts';

// 로그인은 JWT 두 장이다. 액세스 토큰으로 묻고, 끝나면 리프레시 토큰으로 두 장을 새로 받는다.
// 여기서는 토큰 자체만 본다. 로그아웃했는지는 DB 가 알고 logins.ts 가 본다. proxy 도 쓰는 파일이라 DB 를 가져오지 않는다

type Use = 'access' | 'refresh';
export type Tokens = Record<Use, string>;
export type Login = { account: Account; login: string };

const SECONDS: Record<Use, number> = { access: 86_400, refresh: 604_800 };
const ISSUER = 'settlement';
// 받아들이는 알고리즘은 하나다. 토큰에 적힌 것을 따라가지 않는다
const ALG = 'HS256';
const SECRET_BYTES = 32;

/** 없거나 빈 글자면 서버를 띄울 때마다 새로 만든다(다시 띄우면 다시 로그인). proxy 와 API 가 같은 열쇠를 보게 process.env 에 둔다 */
function secret(): Uint8Array {
  const key = Buffer.from((process.env.JWT_SECRET ||= randomBytes(SECRET_BYTES).toString('hex')));
  if (key.length < SECRET_BYTES) throw new Error(`JWT_SECRET 이 너무 짧습니다. ${SECRET_BYTES}바이트 이상으로 정해 주십시오.`);
  return key;
}

function same(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export function findAccount(id: unknown, password: unknown): Account | null {
  if (typeof id !== 'string' || typeof password !== 'string') return null;
  return ACCOUNTS.find((a) => a.id === id && same(a.password, password)) ?? null;
}

/** 끝나는 때 */
export const endOf = (use: Use, at: Date) => new Date((seconds(at) + SECONDS[use]) * 1000);
const seconds = (at: Date) => Math.floor(at.getTime() / 1000);

/** 같은 것을 넣으면 같은 토큰이 나온다. 용도(aud)를 적어 서로 바꿔 쓸 수 없게 한다. 역할은 적지 않는다. 늘 계정에서 읽는다 */
export async function issue(use: Use, { account, login }: Login, at: Date, id?: string): Promise<string> {
  return new SignJWT({ iss: ISSUER, aud: use, sub: account.id, sid: login, ...(id && { jti: id }), iat: seconds(at), exp: seconds(at) + SECONDS[use] }).setProtectedHeader({ alg: ALG }).sign(secret());
}

/** 이 리프레시 토큰을 그때 바꾼 새 토큰. 열쇠가 있어야 만들 수 있고, 같은 때로 다시 부르면 같은 토큰이다 */
export const nextRefresh = (token: string, login: Login, usedAt: Date) => issue('refresh', login, usedAt, createHmac('sha256', secret()).update(token).digest('base64url'));

export async function verify(use: Use, token: string | undefined, now = new Date()): Promise<Login | null> {
  if (!token) return null;
  const key = secret();
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: [ALG], issuer: ISSUER, audience: use, requiredClaims: ['exp'], currentDate: now });
    const account = ACCOUNTS.find((a) => a.id === payload.sub);
    return account && typeof payload.sid === 'string' ? { account, login: payload.sid } : null;
  } catch (error) {
    if (error instanceof errors.JOSEError) return null;
    throw error;
  }
}

const NAME: Record<Use, string> = { access: 'settlement_access', refresh: 'settlement_refresh' };

/** 두 토큰을 담는 쿠키. null 이면 지운다 */
export const cookiesOf = (tokens: Tokens | null) =>
  (['access', 'refresh'] as const).map((use) => `${NAME[use]}=${tokens?.[use] ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${tokens ? SECONDS[use] : 0}`);

export function tokenIn(header: string | null, use: Use): string | undefined {
  const found = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${NAME[use]}=`));
  return found?.slice(NAME[use].length + 1);
}

/** 어느 화면을 열지 정할 때만 쓴다. 액세스가 끝났어도 리프레시가 남았으면 화면을 열고, 화면이 API 에 물을 때 새로 받는다 */
export const visitorOf = async (header: string | null): Promise<Account | null> => ((await verify('access', tokenIn(header, 'access'))) ?? (await verify('refresh', tokenIn(header, 'refresh'))))?.account ?? null;
