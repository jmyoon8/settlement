import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { DELETE, GET as ME, POST } from '../src/app/api/session/route.ts';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { ACCOUNTS, canOpen } from '../src/lib/accounts.ts';
import { accountOf, issueToken } from '../src/server/session.ts';
import { seededApp } from './db.ts';

seededApp();

const login = (body: unknown) => POST(new Request('http://localhost/api/session', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
const settlement = (headers: Record<string, string>, query = '') =>
  GET(new Request(`http://localhost/api/settlements/2026-11${query}`, { headers }), { params: Promise.resolve({ month: '2026-11' }) });
const cookieOf = async (id: string, password: string) => ((await login({ id, password })).headers.get('set-cookie') ?? '').split(';')[0] ?? '';
const quiet = (t: { mock: typeof test.mock }) => t.mock.method(console, 'error', () => {});

test('로그인: 계정마다 자기 역할의 정산만 받는다', async () => {
  for (const { id, password, role, dealerId } of ACCOUNTS) {
    const res = await settlement({ cookie: await cookieOf(id, password) });
    const body = await res.json();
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

test('로그인: 쿠키는 스크립트가 읽지 못하고 다른 사이트의 요청에 실리지 않는다', async () => {
  const res = await login({ id: 'owner', password: 'owner1234' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { home: '/owner/dashboard/2026-11' });
  assert.match(res.headers.get('set-cookie') ?? '', /^settlement_session=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=28800$/);
});

test('로그인: 틀린 비밀번호·없는 계정·깨진 요청은 같은 문장으로 거절하고 쿠키를 주지 않는다', async () => {
  for (const body of [{ id: 'owner', password: 'x' }, { id: 'nobody', password: 'owner1234' }, { id: 'owner' }, {}, null, 'not json', { id: ['owner'], password: ['owner1234'] }]) {
    const res = await login(body);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.deepEqual(await res.json(), { error: { code: 'login_failed', message: '아이디 또는 비밀번호가 올바르지 않습니다.' } });
  }
});

test('정산 API: 로그인하지 않으면 역할 헤더를 보내도 거절한다', async (t) => {
  quiet(t);
  for (const headers of [{}, { 'x-role': 'owner' }, { 'x-role': 'dealer', 'x-dealer-id': 'd-01' }, { cookie: 'settlement_session=owner' }, { cookie: 'settlement_session=' }] as Record<string, string>[]) {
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

test('세션: 글자를 바꾸거나 시간이 지나면 무효다', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const token = issueToken('dealer1', now);
  assert.equal(accountOf(token, now)?.id, 'dealer1');
  assert.equal(accountOf(token, now + 8 * 3600_000 - 1)?.id, 'dealer1');
  assert.equal(accountOf(token, now + 8 * 3600_000), null);
  for (const bad of [token.replace('dealer1', 'owner'), token.replace(/\d{13}/, '9999999999999'), token.slice(0, -1), `${token}x`, '..', 'owner.9999999999999.', undefined]) assert.equal(accountOf(bad, now), null, String(bad));
});

test('세션: 열쇠가 빈 글자로 들어와도 빈 열쇠로 서명하지 않는다', (t) => {
  const before = process.env.SESSION_SECRET;
  t.after(() => {
    process.env.SESSION_SECRET = before;
  });
  process.env.SESSION_SECRET = '';
  const body = 'owner.9999999999999';
  assert.equal(accountOf(`${body}.${createHmac('sha256', '').update(body).digest('base64url')}`), null);
  assert.equal(accountOf(issueToken('owner'))?.id, 'owner');
});

test('로그아웃: 쿠키를 지운다', async () => {
  const res = DELETE();
  assert.equal(res.status, 204);
  assert.match(res.headers.get('set-cookie') ?? '', /^settlement_session=; .*Max-Age=0$/);
});

test('화면 권한: 자기 역할과 자기 딜러 ID 의 화면만 연다', () => {
  const of = (id: string) => ACCOUNTS.find((a) => a.id === id)!;
  assert.ok(canOpen(of('owner'), { role: 'owner', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(canOpen(of('dealer2'), { role: 'dealer', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(!canOpen(of('dealer2'), { role: 'dealer', dealerId: 'd-01', month: '2026-11' }));
  assert.ok(!canOpen(of('dealer2'), { role: 'owner', dealerId: 'd-02', month: '2026-11' }));
  assert.ok(!canOpen(of('viewer'), { role: 'owner', dealerId: '', month: '2026-11' }));
});
