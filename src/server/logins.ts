import { createHash, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../domain/errors.ts';
import { promisify } from 'node:util';
import { ACCOUNTS, type Account } from '../lib/accounts.ts';
import { appPool, SNAPSHOT, transaction, WRITE } from './db.ts';
import { endOf, issue, nextRefresh, verify, type Tokens } from './session.ts';

// 살아 있는 로그인은 DB 의 logins 에 줄이 있다. 줄을 지우면 이미 나간 토큰도 모두 쓸 수 없다

/** 방금 쓴 토큰이 또 와도 봐주는 시간. 화면이 답을 기다리는 15초에 사람이 다시 누를 틈을 더했다 */
const GRACE_MS = 60_000;

const hashOf = (token: string) => createHash('sha256').update(token).digest();

const derive = promisify(scrypt);

export async function findAccount(id: unknown, password: unknown, pool = appPool()): Promise<Account | null> {
  if (typeof id !== 'string' || typeof password !== 'string' || password.length > 256) return null;
  const account = ACCOUNTS.find((a) => a.id === id);
  if (!account) return null;
  const row = await transaction(pool, SNAPSHOT, async (client) => {
    const result = await client.query<{ salt: string; password_hash: Buffer }>(
      'SELECT salt, password_hash FROM demo_accounts WHERE id = $1 AND role = $2 AND dealer_id IS NOT DISTINCT FROM $3',
      [id, account.role, account.dealerId || null],
    );
    return result.rows[0];
  });
  if (!row) return null;
  const hash = await derive(password, row.salt, 32) as Buffer;
  return timingSafeEqual(hash, row.password_hash) ? account : null;
}

export async function startLogin(account: Account, now = new Date(), pool = appPool()): Promise<Tokens> {
  const login = { account, login: randomUUID() };
  const tokens = { access: await issue('access', login, now), refresh: await issue('refresh', login, now, randomUUID()) };
  await transaction(pool, WRITE, async (client) => {
    await client.query('DELETE FROM logins WHERE expires_at <= $1', [now]);
    await client.query('INSERT INTO logins (id, account_id, expires_at) VALUES ($1, $2, $3)', [login.login, account.id, endOf('refresh', now)]);
    await keep(client, login.login, tokens.refresh);
  });
  return tokens;
}

/** 정산을 묻는 요청마다 본다. 로그아웃하기 전에 복사해 둔 액세스 토큰을 막는 것이 이것이다 */
export const isLive = (login: string, now = new Date(), pool = appPool()): Promise<boolean> =>
  transaction(pool, SNAPSHOT, async (client) => (await client.query('SELECT FROM logins WHERE id = $1 AND expires_at > $2', [login, now])).rowCount === 1);

/**
 * 리프레시 토큰을 새것으로 바꾼다. 이미 쓴 토큰이 또 오면 누가 훔친 것으로 보고 그 로그인을 끊는다.
 * 탭 여럿이 함께 갱신하거나 답이 끊겨 다시 보낸 것일 수도 있어 잠깐은 봐준다. 그때는 새로 만들지 않고 이미 바꿔 준 그 토큰을 다시 준다.
 * 그래서 쓸 수 있는 토큰은 언제나 하나다. 훔친 쪽이 이 틈에 받아 가도 기한이 늘지 않고, 둘 다 쓰면 다음 갱신에서 드러난다.
 */
export async function renewLogin(given: string | undefined, now = new Date(), pool = appPool()): Promise<Tokens> {
  const login = await verify('refresh', given, now);
  if (!given || !login) throw new AppError('login_required');
  const refresh = await transaction(pool, WRITE, async (client) => {
    if (!(await client.query('SELECT FROM logins WHERE id = $1 AND expires_at > $2 FOR UPDATE', [login.login, now])).rowCount) return null;
    const { rows } = await client.query<{ hash: Buffer; usedAt: Date | null }>('SELECT hash, used_at AS "usedAt" FROM refresh_tokens WHERE login_id = $1', [login.login]);
    const usedAt = new Map(rows.map((r) => [r.hash.toString('hex'), r.usedAt]));
    const used = (token: string) => usedAt.get(hashOf(token).toString('hex'));

    const first = used(given);
    if (first === undefined || (first && now.getTime() - first.getTime() > GRACE_MS)) {
      // 여기서 던지면 지운 것까지 되돌아간다. 밖에서 던진다
      await client.query('DELETE FROM logins WHERE id = $1', [login.login]);
      return undefined;
    }
    let token = given;
    for (let at = used(token); at; at = used(token)) token = await nextRefresh(token, login, at);
    if (token !== given) return token;

    const next = await nextRefresh(given, login, now);
    await client.query('DELETE FROM refresh_tokens WHERE login_id = $1 AND used_at < $2', [login.login, new Date(now.getTime() - GRACE_MS)]);
    await client.query('UPDATE refresh_tokens SET used_at = $2 WHERE hash = $1', [hashOf(given), now]);
    await keep(client, login.login, next);
    await client.query('UPDATE logins SET expires_at = $2 WHERE id = $1', [login.login, endOf('refresh', now)]);
    return next;
  });
  if (!refresh) throw new AppError('login_required', refresh === undefined ? `refresh token reused, login ended: ${login.account.id}` : 'login already ended');
  return { access: await issue('access', login, now), refresh };
}

/** 이 토큰들의 로그인을 끊는다. 둘 중 하나만 살아 있어도 된다 */
export async function endLogin(tokens: Partial<Record<keyof Tokens, string | undefined>>, now = new Date(), pool = appPool()): Promise<void> {
  const logins = [await verify('access', tokens.access, now), await verify('refresh', tokens.refresh, now)].flatMap((found) => found?.login ?? []);
  if (logins.length) await transaction(pool, WRITE, (client) => client.query('DELETE FROM logins WHERE id = ANY($1)', [logins]));
}

const keep = (client: PoolClient, login: string, refresh: string) => client.query('INSERT INTO refresh_tokens (hash, login_id) VALUES ($1, $2)', [hashOf(refresh), login]);
