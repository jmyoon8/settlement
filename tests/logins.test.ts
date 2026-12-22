import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { createPool } from '../src/server/db.ts';
import { endLogin, isLive, renewLogin, startLogin } from '../src/server/logins.ts';
import { issue, verify } from '../src/server/session.ts';
import { openDb } from './db.ts';

const AT = new Date('2026-12-13T12:00:00Z');
const later = (ms: number) => new Date(AT.getTime() + ms);
const [MINUTE, DAY] = [60_000, 86_400_000];
const account = (id: string) => ACCOUNTS.find((a) => a.id === id)!;
const refused = { code: 'login_required' };
const open = async (t: TestContext) => {
  const db = await openDb();
  t.after(db.drop);
  return db.pool;
};
const loginOf = async (access: string, now: Date) => (await verify('access', access, now))!.login;
const count = async (pool: Pool, table: string) => (await pool.query(`SELECT FROM ${table}`)).rowCount;

test('로그인: 토큰의 원문은 DB 에 없고, 정산 자료의 판은 그대로다', async (t) => {
  const pool = await open(t);
  const version = async () => (await pool.query('SELECT version FROM data_version')).rows[0].version;
  const before = await version();
  const first = await startLogin(account('owner'), AT, pool);
  const second = await renewLogin(first.refresh, later(DAY), pool);
  const { rows } = await pool.query("SELECT (SELECT string_agg(l::text, ' ') FROM logins l) || (SELECT string_agg(r::text || encode(hash, 'escape'), ' ') FROM refresh_tokens r) AS text");
  for (const token of [first.access, first.refresh, second.access, second.refresh]) for (const part of token.split('.').slice(1)) assert.ok(!rows[0].text.includes(part));
  assert.equal(await version(), before);
});

test('갱신: 쓸 때마다 새 토큰이고 새것은 다시 7일이다. 계정과 로그인은 그대로다', async (t) => {
  const pool = await open(t);
  const first = await startLogin(account('dealer2'), AT, pool);
  const second = await renewLogin(first.refresh, later(6 * DAY), pool);
  assert.notEqual(second.refresh, first.refresh);
  const third = await renewLogin(second.refresh, later(6 * DAY + 1000), pool);
  assert.notEqual(third.refresh, second.refresh);
  assert.deepEqual(await verify('access', third.access, later(7 * DAY)), { account: account('dealer2'), login: await loginOf(first.access, AT) });
  assert.ok(await verify('refresh', third.refresh, later(13 * DAY + 999)));
  assert.equal(await verify('refresh', third.refresh, later(13 * DAY + 1000)), null);
  // 처음 토큰의 7일이 지나도 로그인은 살아 있다
  assert.equal(await isLive(await loginOf(first.access, AT), later(8 * DAY), pool), true);
});

test('갱신: 7일 바로 앞까지 되고 그 순간부터 안 된다', async (t) => {
  const pool = await open(t);
  const [a, b] = [await startLogin(account('owner'), AT, pool), await startLogin(account('owner'), AT, pool)];
  await renewLogin(a.refresh, later(7 * DAY - 1), pool);
  await assert.rejects(renewLogin(b.refresh, later(7 * DAY), pool), refused);
  assert.equal(await isLive(await loginOf(b.access, AT), later(7 * DAY), pool), false);
});

test('재사용 탐지: 이미 쓴 토큰이 유예가 지나 또 오면 그 로그인 전체를 끊는다. 다른 로그인은 그대로다', async (t) => {
  const pool = await open(t);
  const [mine, other] = [await startLogin(account('owner'), AT, pool), await startLogin(account('owner'), AT, pool)];
  const next = await renewLogin(mine.refresh, later(DAY), pool);
  await assert.rejects(renewLogin(mine.refresh, later(DAY + MINUTE + 1), pool), refused);
  // 새 토큰을 가진 쪽도 함께 끊긴다. 어느 쪽이 훔친 것인지 모른다
  await assert.rejects(renewLogin(next.refresh, later(DAY + MINUTE + 2), pool), refused);
  assert.equal(await isLive(await loginOf(next.access, later(DAY)), later(DAY + MINUTE + 2), pool), false);
  assert.equal(await isLive(await loginOf(other.access, AT), later(DAY), pool), true);
  await renewLogin(other.refresh, later(DAY + MINUTE), pool);
});

test('재사용 탐지: 여러 번 바꾼 뒤 아주 옛 토큰이 와도 끊는다', async (t) => {
  const pool = await open(t);
  const first = await startLogin(account('owner'), AT, pool);
  let now = first;
  for (let day = 1; day <= 5; day++) now = await renewLogin(now.refresh, later(day * DAY), pool);
  await assert.rejects(renewLogin(first.refresh, later(5 * DAY + 1), pool), refused);
  await assert.rejects(renewLogin(now.refresh, later(5 * DAY + 2), pool), refused);
});

test('유예: 1분 안에 같은 토큰이 또 오면 같은 새 토큰을 준다. 새 7일을 주거나 갈래를 만들지 않는다', async (t) => {
  const pool = await open(t);
  const first = await startLogin(account('owner'), AT, pool);
  const second = await renewLogin(first.refresh, later(DAY), pool);
  const expires = async () => (await pool.query('SELECT expires_at FROM logins')).rows[0].expires_at.toISOString();
  const until = await expires();
  for (const wait of [1, 30_000, MINUTE]) assert.equal((await renewLogin(first.refresh, later(DAY + wait), pool)).refresh, second.refresh, `${wait}ms`);
  assert.equal(await expires(), until);
  assert.equal((await pool.query('SELECT FROM refresh_tokens WHERE used_at IS NULL')).rowCount, 1);
  // 유예로 받은 쪽과 원래 쪽은 같은 토큰을 가졌다. 한쪽이 쓰고 나면 다른 쪽이 쓸 때 드러난다
  await renewLogin(second.refresh, later(2 * DAY), pool);
  await assert.rejects(renewLogin(second.refresh, later(2 * DAY + MINUTE + 1), pool), refused);
  assert.equal(await count(pool, 'logins'), 0);
});

test('유예: 늦게 온 옛 토큰보다 앞서 두 번 바뀌었어도 쫓아내지 않고 지금 토큰을 준다', async (t) => {
  const pool = await open(t);
  const first = await startLogin(account('owner'), AT, pool);
  const second = await renewLogin(first.refresh, later(DAY), pool);
  const third = await renewLogin(second.refresh, later(DAY + 500), pool);
  assert.equal((await renewLogin(first.refresh, later(DAY + 900), pool)).refresh, third.refresh);
  await renewLogin(third.refresh, later(2 * DAY), pool);
});

test('동시 갱신: 탭 여럿이 함께 갱신해도 모두 같은 새 토큰을 받는다', async (t) => {
  const pool = await open(t);
  const { refresh } = await startLogin(account('owner'), AT, pool);
  // 그냥 함께 부르면 연결을 여는 사이 첫 갱신이 끝나 겹치지 않는다. 로그인 줄을 붙잡아 모두 모이게 한 뒤 놓는다
  const holder = await pool.connect();
  await holder.query('BEGIN');
  await holder.query('SELECT FROM logins FOR UPDATE');
  const asking = Promise.all(Array.from({ length: 9 }, (_, i) => renewLogin(refresh, later(DAY + i), pool)));
  await new Promise((done) => setTimeout(done, 300));
  await holder.query('COMMIT');
  holder.release();
  const all = await asking;
  assert.equal(new Set(all.map((x) => x.refresh)).size, 1);
  assert.notEqual(all[0]!.refresh, refresh);
  await renewLogin(all[0]!.refresh, later(2 * DAY), pool);
});

test('갱신: 액세스 토큰이나 없는 로그인의 토큰, 빈 값으로는 되지 않는다', async (t) => {
  const pool = await open(t);
  const { access } = await startLogin(account('owner'), AT, pool);
  const stranger = await issue('refresh', { account: account('owner'), login: '11111111-1111-4111-8111-111111111111' }, AT);
  for (const token of [access, stranger, '', undefined]) await assert.rejects(renewLogin(token, AT, pool), refused);
  assert.equal(await isLive(await loginOf(access, AT), AT, pool), true);
});

test('로그아웃: 그 로그인만 끊긴다. 액세스가 만료됐어도 리프레시만으로 되고, 이미 끝난 로그인이어도 된다', async (t) => {
  const pool = await open(t);
  const [a, b, c] = [await startLogin(account('owner'), AT, pool), await startLogin(account('owner'), AT, pool), await startLogin(account('owner'), AT, pool)];
  const live = async () => Promise.all([a, b, c].map(async (x) => isLive(await loginOf(x.access, AT), later(1), pool)));
  await endLogin({ access: a.access, refresh: a.refresh }, AT, pool);
  assert.deepEqual(await live(), [false, true, true]);
  await endLogin({ access: b.access, refresh: b.refresh }, later(2 * DAY), pool);
  assert.deepEqual(await live(), [false, false, true]);
  await endLogin({ access: c.access, refresh: undefined }, AT, pool);
  assert.deepEqual(await live(), [false, false, false]);
  await endLogin({ access: a.access, refresh: a.refresh }, AT, pool);
  await endLogin({ access: 'x', refresh: undefined }, AT, pool);
  await assert.rejects(renewLogin(a.refresh, AT, pool), refused);
});

test('정리: 끝난 로그인은 다음 로그인 때, 쓴 토큰은 갱신할 때 지워져 쌓이지 않는다', async (t) => {
  const pool = await open(t);
  for (let i = 0; i < 5; i++) await startLogin(account('owner'), AT, pool);
  let { refresh } = await startLogin(account('viewer'), later(7 * DAY), pool);
  assert.deepEqual([await count(pool, 'logins'), await count(pool, 'refresh_tokens')], [1, 1]);
  for (let day = 8; day < 28; day++) ({ refresh } = await renewLogin(refresh, later(day * DAY), pool));
  assert.equal(await count(pool, 'refresh_tokens'), 2);
});

test('DB 에 못 붙으면 살아 있다고 보지 않고 오류로 끝난다', async () => {
  const down = createPool('postgres://app-user:x@127.0.0.1:1/x');
  const refresh = await issue('refresh', { account: account('owner'), login: '11111111-1111-4111-8111-111111111111' }, AT);
  for (const run of [() => isLive('11111111-1111-4111-8111-111111111111', AT, down), () => startLogin(account('owner'), AT, down), () => renewLogin(refresh, AT, down), () => endLogin({ access: undefined, refresh }, AT, down)])
    await assert.rejects(run(), { code: 'data_unavailable' });
});
