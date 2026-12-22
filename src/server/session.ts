import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ACCOUNTS, type Account } from '../lib/accounts.ts';

// 로그인 표는 「계정.만료시각.서명」 글자다. 서명이 있어 브라우저에서 계정이나 시각을 바꾸면 무효가 된다.

const NAME = 'settlement_session';
const HOURS_8 = 8 * 3600;

// 열쇠를 주지 않거나 빈 글자면 서버를 띄울 때마다 새로 만든다(다시 띄우면 다시 로그인). proxy 와 API 가 같은 열쇠를 보게 process.env 에 둔다
const secret = () => (process.env.SESSION_SECRET ||= randomBytes(32).toString('hex'));
const sign = (text: string) => createHmac('sha256', secret()).update(text).digest('base64url');

function same(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

export function findAccount(id: unknown, password: unknown): Account | null {
  if (typeof id !== 'string' || typeof password !== 'string') return null;
  return ACCOUNTS.find((a) => a.id === id && same(a.password, password)) ?? null;
}

export function issueToken(id: string, now = Date.now()): string {
  const body = `${id}.${now + HOURS_8 * 1000}`;
  return `${body}.${sign(body)}`;
}

export function accountOf(token: string | undefined, now = Date.now()): Account | null {
  const [id, until, signature, ...rest] = token?.split('.') ?? [];
  if (!id || !until || !signature || rest.length || !same(signature, sign(`${id}.${until}`)) || Number(until) <= now) return null;
  return ACCOUNTS.find((a) => a.id === id) ?? null;
}

export function accountFromCookie(header: string | null): Account | null {
  const found = header?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${NAME}=`));
  return accountOf(found?.slice(NAME.length + 1));
}

export const sessionCookie = (token: string) => `${NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? HOURS_8 : 0}`;
