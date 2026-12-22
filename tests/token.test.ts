import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { cookiesOf, issue, tokenIn, verify } from '../src/server/session.ts';

const LOGIN = { account: ACCOUNTS.find((a) => a.id === 'dealer2')!, login: '11111111-1111-4111-8111-111111111111' };
const AT = new Date('2026-12-13T12:00:00Z');
const later = (ms: number) => new Date(AT.getTime() + ms);
const DAY = 86_400_000;
const SECRET = 'x'.repeat(32);
const secret = (t: TestContext, value: string) => {
  const before = process.env.JWT_SECRET;
  t.after(() => {
    if (before === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = before;
  });
  process.env.JWT_SECRET = value;
};

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** 우리 코드를 거치지 않고 토큰을 만든다 */
const forge = (header: object, claims: object, hash = 'sha256', key = SECRET) => {
  const body = `${encode(header)}.${encode(claims)}`;
  return `${body}.${createHmac(hash, key).update(body).digest('base64url')}`;
};
const claims = { iss: 'settlement', aud: 'access', sub: 'owner', sid: LOGIN.login, iat: AT.getTime() / 1000, exp: AT.getTime() / 1000 + 86_400 };

test('토큰: 액세스는 1일, 리프레시는 7일. 바로 앞까지 되고 그 순간부터 안 된다', async () => {
  for (const [use, days] of [['access', 1], ['refresh', 7]] as const) {
    const token = await issue(use, LOGIN, AT);
    assert.deepEqual(await verify(use, token, AT), LOGIN);
    assert.deepEqual(await verify(use, token, later(days * DAY - 1)), LOGIN);
    assert.equal(await verify(use, token, later(days * DAY)), null);
  }
});

test('토큰: 액세스와 리프레시를 서로 바꿔 쓸 수 없다', async () => {
  assert.equal(await verify('refresh', await issue('access', LOGIN, AT), AT), null);
  assert.equal(await verify('access', await issue('refresh', LOGIN, AT), AT), null);
});

test('토큰: 서명, 알고리즘, 발급자, 용도, 계정이 틀리면 거절한다', async (t) => {
  secret(t, SECRET);
  const HS256 = { alg: 'HS256' };
  // 손으로 만든 것이 맞게 만들어졌는지 먼저 본다. 틀리게 만들면 아래가 늘 통과한다
  assert.equal((await verify('access', forge(HS256, claims), AT))?.account.id, 'owner');
  const good = forge(HS256, claims);
  const [head, body, signature] = good.split('.') as [string, string, string];
  const bad: [string, string | undefined][] = [
    ['다른 열쇠', forge(HS256, claims, 'sha256', 'y'.repeat(32))],
    ['서명 한 글자', `${head}.${body}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`],
    ['서명이 한 글자 짧음', good.slice(0, -1)],
    ['서명이 한 글자 김', `${good}x`],
    ['서명 없음', `${head}.${body}.`],
    ['내용만 바꿈', `${head}.${encode({ ...claims, sub: 'viewer' })}.${signature}`],
    ['alg none', `${encode({ alg: 'none' })}.${body}.`],
    ['alg none 에 서명을 붙임', forge({ alg: 'none' }, claims)],
    ['HS512', forge({ alg: 'HS512' }, claims, 'sha512')],
    ['HS512 라 적고 HS256 으로 서명', forge({ alg: 'HS512' }, claims)],
    ['alg 없음', forge({}, claims)],
    ['다른 iss', forge(HS256, { ...claims, iss: 'other' })],
    ['iss 없음', forge(HS256, { ...claims, iss: undefined })],
    ['aud 없음', forge(HS256, { ...claims, aud: undefined })],
    ['없는 계정', forge(HS256, { ...claims, sub: 'nobody' })],
    ['계정 없음', forge(HS256, { ...claims, sub: undefined })],
    ['로그인 없음', forge(HS256, { ...claims, sid: undefined })],
    ['끝나는 때 없음', forge(HS256, { ...claims, exp: undefined })],
    ['빈 글자', ''], ['점만', '..'], ['긴 글자', 'x'.repeat(50_000)], ['없음', undefined],
  ];
  for (const [name, token] of bad) assert.equal(await verify('access', token, AT), null, name);
});

test('토큰: 역할을 담지 않는다. 계정에서 읽는다', async (t) => {
  secret(t, SECRET);
  const payload = JSON.parse(Buffer.from((await issue('access', LOGIN, AT)).split('.')[1]!, 'base64url').toString());
  assert.deepEqual(Object.keys(payload).toSorted(), ['aud', 'exp', 'iat', 'iss', 'sid', 'sub']);
  const claimed = await verify('access', forge({ alg: 'HS256' }, { ...claims, sub: 'dealer2', role: 'owner', dealerId: 'd-01' }), AT);
  assert.deepEqual([claimed?.account.role, claimed?.account.dealerId], ['dealer', 'd-02']);
});

test('열쇠: 비어 있으면 새로 만들고, 32바이트보다 짧으면 값을 말하지 않고 멈춘다', async (t) => {
  secret(t, '');
  const token = await issue('access', LOGIN, AT);
  assert.deepEqual(await verify('access', token, AT), LOGIN);
  assert.ok(Buffer.byteLength(process.env.JWT_SECRET ?? '') >= 32);
  for (const empty of ['', ' ']) assert.equal(await verify('access', forge({ alg: 'HS256' }, claims, 'sha256', empty), AT), null);
  for (const short of ['a-short-word', 'z'.repeat(31)]) {
    process.env.JWT_SECRET = short;
    for (const use of [() => issue('access', LOGIN, AT), () => verify('access', token, AT)])
      await assert.rejects(use(), (e: Error) => /JWT_SECRET.*32바이트/.test(e.message) && !e.message.includes(short));
  }
  process.env.JWT_SECRET = '가'.repeat(11); // 33바이트
  assert.deepEqual(await verify('access', await issue('access', LOGIN, AT), AT), LOGIN);
});

test('쿠키: 둘 다 스크립트가 못 읽고 다른 사이트의 요청에 실리지 않으며, 수명이 토큰과 같다', () => {
  assert.deepEqual(cookiesOf({ access: 'a', refresh: 'r' }), [
    'settlement_access=a; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400',
    'settlement_refresh=r; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800',
  ]);
  assert.deepEqual(cookiesOf(null), ['settlement_access=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0', 'settlement_refresh=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0']);
  const header = 'a=1; xsettlement_access=no; settlement_access=A; settlement_refresh=R; settlement_access=B';
  assert.deepEqual([tokenIn(header, 'access'), tokenIn(header, 'refresh'), tokenIn(null, 'access'), tokenIn('a=1', 'refresh')], ['A', 'R', undefined, undefined]);
});
