import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET as DASHBOARD } from '../src/app/api/dashboard/[month]/route.ts';
import { POST as REFRESH } from '../src/app/api/session/refresh/route.ts';
import { DELETE, GET as ME, POST } from '../src/app/api/session/route.ts';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { ACCOUNTS, canOpen } from '../src/lib/accounts.ts';
import { appPool } from '../src/server/db.ts';
import { seededApp } from './db.ts';
import { accountOf, cookieOf as strangerOf } from './fixtures.ts';

seededApp();

const login = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request('http://localhost/api/session', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }));
const settlement = (headers: Record<string, string>, query = '') =>
  GET(new Request(`http://localhost/api/settlements/2026-11${query}`, { headers }), { params: Promise.resolve({ month: '2026-11' }) });
const quiet = (t: { mock: typeof test.mock }) => t.mock.method(console, 'error', () => {});

/** 브라우저가 답의 쿠키를 받아 다음 요청에 싣는 모양 */
const cookiesIn = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]!).join('; ');
const cookieOf = async (id: string, password: string) => cookiesIn(await login({ id, password }));
const tokensOf = (cookie: string) => {
  const [access, refresh] = cookie.split('; ').map((c) => c.split('=')[1]!) as [string, string];
  return { access, refresh };
};
const refresh = (cookie: string, headers: Record<string, string> = {}) => REFRESH(new Request('http://localhost/api/session/refresh', { method: 'POST', headers: { cookie, ...headers } }));
const logout = (cookie: string, headers: Record<string, string> = {}) => DELETE(new Request('http://localhost/api/session', { method: 'DELETE', headers: { cookie, ...headers } }));
/** 로그인해야 하는 API 모두: 정산(JSON·CSV), 대시보드, 내 이름 */
const statuses = async (cookie: string) => {
  const dashboard = DASHBOARD(new Request('http://localhost/api/dashboard/2026-11', { headers: { cookie } }), { params: Promise.resolve({ month: '2026-11' }) });
  const all = await Promise.all([settlement({ cookie }), settlement({ cookie }, '?format=csv'), dashboard, ME(new Request('http://localhost/api/session', { headers: { cookie } }))]);
  return all.map((res) => res.status);
};
const OPEN = [200, 200, 200, 200];
const SHUT = [401, 401, 401, 401];
const CLEARED = ['settlement_access=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0', 'settlement_refresh=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'];
/** 앱의 DB 가 잠깐 안 되는 때 */
const dbDown = (t: { mock: typeof test.mock }) => t.mock.method(appPool(), 'connect', () => Promise.reject(new Error('down')));

test('로그인: 계정마다 자기 역할의 정산만 받고, 처방 담당은 받지 못한다', async (t) => {
  quiet(t);
  for (const { id, password, role, dealerId } of ACCOUNTS) {
    const res = await settlement({ cookie: await cookieOf(id, password) });
    const body = await res.json();
    if (role === 'prescriber') {
      assert.deepEqual([res.status, body.error.code], [403, 'forbidden']);
      continue;
    }
    assert.deepEqual([res.status, body.role], [200, role], id);
    if (dealerId) assert.deepEqual([...new Set(body.rows.map((r: { dealerId: string }) => r.dealerId))], [dealerId]);
  }
});

test('내 이름: 로그인한 본인의 이름만 주고, 다른 딜러의 이름은 없다', async (t) => {
  quiet(t);
  const me = (headers: Record<string, string>) => ME(new Request('http://localhost/api/session?dealer=d-01', { headers }));
  const two = await me({ cookie: await cookieOf('dealer2', 'dealer2234'), 'x-role': 'owner', 'x-dealer-id': 'd-01' });
  assert.deepEqual([two.status, two.headers.get('x-viewer'), two.headers.get('cache-control'), await two.json()], [200, 'dealer/d-02', 'no-store', { name: '이영희' }]);
  assert.deepEqual(await (await me({ cookie: await cookieOf('accountant', 'accountant1234') })).json(), { name: '정산 담당' });
  assert.equal((await me({ 'x-role': 'dealer', 'x-dealer-id': 'd-01' })).status, 401);
});

test('로그인: 쿠키는 스크립트가 읽지 못하고 다른 사이트의 요청에 실리지 않는다. 본문에는 토큰이 없다', async () => {
  const res = await login({ id: 'owner', password: 'owner1234' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { home: '/owner/dashboard/2026-11' });
  const [access, long, ...rest] = res.headers.getSetCookie();
  assert.match(access ?? '', /^settlement_access=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=86400$/);
  assert.match(long ?? '', /^settlement_refresh=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/);
  assert.deepEqual(rest, []);
});

test('로그인: 틀린 비밀번호·없는 계정·깨진 요청은 같은 문장으로 거절하고 쿠키를 주지 않는다', async () => {
  for (const body of [{ id: 'owner', password: 'x' }, { id: 'nobody', password: 'owner1234' }, { id: 'owner' }, {}, null, 'not json', { id: ['owner'], password: ['owner1234'] }]) {
    const res = await login(body);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(await res.json(), { error: { code: 'login_failed', message: '아이디 또는 비밀번호가 올바르지 않습니다.' } });
  }
});

test('로그인: 비밀번호가 맞아도 다른 사이트에서 보냈거나 JSON 이 아니면 거절하고 쿠키를 주지 않는다', async (t) => {
  quiet(t);
  const right = { id: 'owner', password: 'owner1234' };
  for (const [headers, status, code] of [
    [{ origin: 'http://evil.example.com' }, 403, 'origin_invalid'],
    [{ origin: 'http://localhost:9999' }, 403, 'origin_invalid'],
    [{ origin: 'null' }, 403, 'origin_invalid'],
    [{ 'content-type': 'application/x-www-form-urlencoded' }, 415, 'json_required'],
    [{ 'content-type': 'text/plain' }, 415, 'json_required'],
  ] as [Record<string, string>, number, string][]) {
    const res = await login(right, headers);
    assert.deepEqual([res.status, (await res.json()).error.code, res.headers.getSetCookie()], [status, code, []], JSON.stringify(headers));
  }
  assert.equal((await login(right, { origin: 'http://localhost', 'content-type': 'application/json; charset=utf-8' })).status, 200);
});

test('로그아웃과 갱신: 다른 사이트에서 보낸 것은 거절하고, 로그인과 쿠키는 그대로다', async (t) => {
  quiet(t);
  const cookie = await cookieOf('owner', 'owner1234');
  const tokens = async () => (await appPool().query('SELECT count(*)::int AS n FROM refresh_tokens')).rows[0].n;
  const before = await tokens();
  for (const origin of ['http://evil.example.com', 'http://localhost:9999', 'null'])
    // 끝난 로그인이어도 쿠키를 지우지 않는다
    for (const [send, from] of [[logout, cookie], [refresh, cookie], [refresh, 'settlement_refresh=x']] as const) {
      const res = await send(from, { origin });
      assert.deepEqual([res.status, (await res.json()).error.code, res.headers.getSetCookie()], [403, 'origin_invalid', []], origin);
    }
  assert.equal(await tokens(), before);
  assert.deepEqual(await statuses(cookie), OPEN);
  // 우리 화면에서 보낸 것은 된다
  assert.equal((await refresh(cookie, { origin: 'http://localhost' })).status, 204);
  assert.equal((await logout(cookie, { origin: 'http://localhost' })).status, 204);
  assert.deepEqual(await statuses(cookie), SHUT);
});

test('정산 API: 로그인하지 않으면 역할 헤더를 보내도 거절한다', async (t) => {
  quiet(t);
  for (const headers of [{}, { 'x-role': 'owner' }, { 'x-role': 'dealer', 'x-dealer-id': 'd-01' }, { cookie: 'settlement_access=owner' }, { cookie: 'settlement_access=' }] as Record<string, string>[]) {
    const res = await settlement(headers);
    assert.equal(res.status, 401);
    assert.deepEqual(Object.fromEntries(res.headers), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    assert.equal((await res.json()).error.code, 'login_required');
  }
});

test('정산 API: 로그인한 딜러가 헤더나 조건으로 역할을 바꿀 수 없다', async () => {
  const cookie = await cookieOf('dealer2', 'dealer2234');
  const mine = await (await settlement({ cookie })).text();
  assert.equal(await (await settlement({ cookie, 'x-role': 'owner' })).text(), mine);
  assert.equal(await (await settlement({ cookie, 'x-role': 'dealer', 'x-dealer-id': 'd-01' }, '?dealer=d-01&dealer=d-03')).text(), mine);
});

test('로그인한 사람의 API: DB 에 없는 로그인, 끝난 액세스 토큰, 리프레시 토큰으로는 열리지 않는다', async (t) => {
  quiet(t);
  const { access, refresh: long } = tokensOf(await cookieOf('owner', 'owner1234'));
  assert.deepEqual(await statuses(`settlement_access=${access}`), OPEN);
  for (const cookie of [await strangerOf('owner'), await strangerOf('owner', 'access', new Date(Date.now() - 86_400_000)), `settlement_access=${long}`, `settlement_refresh=${long}`]) assert.deepEqual(await statuses(cookie), SHUT);
});

test('로그아웃: 쿠키를 지우고, 복사해 둔 두 토큰도 바로 못 쓴다. 다른 기기의 로그인은 그대로다', async (t) => {
  quiet(t);
  const [here, there] = [await cookieOf('owner', 'owner1234'), await cookieOf('owner', 'owner1234')];
  assert.deepEqual(await statuses(here), OPEN);
  const res = await logout(here);
  assert.deepEqual([res.status, await res.text(), res.headers.getSetCookie()], [204, '', CLEARED]);
  assert.deepEqual(await statuses(here), SHUT);
  assert.equal((await refresh(here)).status, 401);
  assert.deepEqual(await statuses(there), OPEN);
  assert.equal((await refresh(there)).status, 204);
});

test('로그아웃: 리프레시 토큰만 남았어도 되고 갱신 전의 액세스 토큰까지 끊긴다. 쿠키가 없거나 이미 끝났어도 된다', async (t) => {
  quiet(t);
  const old = await cookieOf('dealer2', 'dealer2234');
  const now = cookiesIn(await refresh(old));
  assert.deepEqual([await statuses(old), await statuses(now)], [OPEN, OPEN]);
  assert.equal((await logout(`settlement_refresh=${tokensOf(now).refresh}`)).status, 204);
  assert.deepEqual([await statuses(old), await statuses(now)], [SHUT, SHUT]);
  for (const cookie of ['', 'settlement_access=x; settlement_refresh=y', now]) {
    const res = await logout(cookie);
    assert.deepEqual([res.status, res.headers.getSetCookie()], [204, CLEARED]);
  }
});

test('갱신 API: 리프레시 토큰만으로 두 쿠키를 새로 주고 본문은 비어 있다', async () => {
  const old = tokensOf(await cookieOf('dealer2', 'dealer2234'));
  const res = await refresh(`settlement_refresh=${old.refresh}`);
  assert.deepEqual([res.status, await res.text(), res.headers.get('cache-control')], [204, '', 'no-store']);
  const shape = res.headers.getSetCookie().map((c) => c.replace(/=[^;]+/, '='));
  assert.deepEqual(shape, ['settlement_access=; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400', 'settlement_refresh=; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800']);
  assert.notEqual(tokensOf(cookiesIn(res)).refresh, old.refresh);
  const mine = await settlement({ cookie: cookiesIn(res) });
  assert.deepEqual([mine.status, mine.headers.get('x-viewer')], [200, 'dealer/d-02']);
});

test('갱신 API: 액세스 토큰, 꾸민 토큰, DB 에 없는 로그인은 401 이고 남은 쿠키를 지운다', async (t) => {
  quiet(t);
  const { access } = tokensOf(await cookieOf('owner', 'owner1234'));
  for (const cookie of ['', 'settlement_refresh=x', `settlement_access=${access}`, `settlement_refresh=${access}`, await strangerOf('owner', 'refresh')]) {
    const res = await refresh(cookie);
    assert.deepEqual([res.status, (await res.json()).error.code, res.headers.getSetCookie()], [401, 'login_required', CLEARED]);
  }
});

test('DB 가 안 되면: 로그인이 살아 있다고 보지 않고 503 이다. 쿠키는 남겨 두어 돌아오면 이어 쓴다', async (t) => {
  quiet(t);
  const cookie = await cookieOf('owner', 'owner1234');
  const down = dbDown(t);
  assert.deepEqual(await statuses(cookie), [503, 503, 503, 503]);
  for (const res of [await refresh(cookie), await login({ id: 'owner', password: 'owner1234' })])
    assert.deepEqual([res.status, (await res.json()).error.code, res.headers.getSetCookie()], [503, 'data_unavailable', []]);
  // 로그아웃만은 이 브라우저의 쿠키를 지운다
  const out = await logout(cookie);
  assert.deepEqual([out.status, out.headers.getSetCookie()], [503, CLEARED]);
  down.mock.restore();
  assert.deepEqual(await statuses(cookie), OPEN);
  assert.equal((await refresh(cookie)).status, 204);
});

test('토큰의 원문은 응답 본문, 로그, DB 어디에도 없다', async (t) => {
  const log = quiet(t);
  const seen: string[] = [];
  const read = async (...all: Response[]) => {
    for (const res of all) seen.push(await res.text());
  };
  const first = await login({ id: 'owner', password: 'owner1234' });
  const second = await refresh(cookiesIn(first));
  const [old, now] = [cookiesIn(first), cookiesIn(second)];
  const { rows } = await appPool().query("SELECT (SELECT string_agg(l::text, ' ') FROM logins l) || (SELECT string_agg(r::text || encode(hash, 'escape'), ' ') FROM refresh_tokens r) AS text");
  await read(first, second, await settlement({ cookie: now }), await settlement({ cookie: now }, '?format=csv'));
  // 훔친 토큰이 드러난 때, 그 뒤의 거절, DB 오류까지 로그를 남기게 한다
  await appPool().query("UPDATE refresh_tokens SET used_at = used_at - interval '2 minutes' WHERE used_at IS NOT NULL");
  await read(await refresh(old), await refresh(now), await settlement({ cookie: now }));
  dbDown(t);
  await read(await settlement({ cookie: now }), await refresh(now), await logout(now));
  const lines = log.mock.calls.flatMap((c) => c.arguments.map(String));
  assert.ok(lines.some((line) => line.includes('refresh token reused, login ended: owner')), lines.join());
  assert.ok(lines.some((line) => line.includes('data_unavailable')), lines.join());
  const text = [...seen, ...lines, rows[0].text].join();
  assert.ok(text.includes('owner'));
  for (const token of [old, now].flatMap((c) => Object.values(tokensOf(c)))) for (const part of token.split('.').slice(1)) assert.ok(!text.includes(part));
});

test('화면 권한: 자기 역할과 자기 딜러 ID 의 화면만 연다', () => {
  assert.ok(canOpen(accountOf('owner'), { role: 'owner', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(canOpen(accountOf('dealer2'), { role: 'dealer', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(!canOpen(accountOf('dealer2'), { role: 'dealer', dealerId: 'd-01', month: '2026-11' }));
  assert.ok(!canOpen(accountOf('dealer2'), { role: 'owner', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(!canOpen(accountOf('viewer'), { role: 'owner', dealerId: '', month: '2026-11' }));
});
