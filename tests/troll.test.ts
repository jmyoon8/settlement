import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST } from '../src/app/api/session/route.ts';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { hrefOf, parsePath } from '../src/lib/routes.ts';
import { toCsv } from '../src/views/csv.ts';
import { loginCookie, seededApp } from './db.ts';
import { as, call, oneDealer, smallData } from './fixtures.ts';

seededApp();

// 일부러 이상하게 쓰는 사람을 흉내 낸다. 어떤 입력이든 정해진 문장으로 거절하고, 값이 새거나 서버가 멈추면 안 된다
const ask = async (month: string, query: string, id: string) =>
  GET(new Request(`http://localhost/api/settlements/x${query}`, { headers: { cookie: await loginCookie(id) } }), { params: Promise.resolve({ month }) });
const quiet = (t: { mock: typeof test.mock }) => t.mock.method(console, 'error', () => {});
const WEIRD = ['', ' ', '2026-1', '2026-00', '2026-13', '2026-11 ', ' 2026-11', '2026-11\n', '2026-11-01', '２０２６-１１', '-2026-11', '__proto__', 'constructor', 'toString', '../data/seed', "2026-11' OR 1=1--", '<script>alert(1)</script>', '\u0000', '💊', '9'.repeat(100_000)];

test('트롤: 이상한 달은 모두 같은 문장으로 거절한다', async (t) => {
  quiet(t);
  for (const month of WEIRD) {
    const res = await ask(month, '', 'owner');
    assert.deepEqual([res.status, (await res.json()).error.code], [400, 'month_invalid'], JSON.stringify(month.slice(0, 30)));
  }
});

test('트롤: 이상한 딜러 조건은 거절하고, 보낸 글자를 되돌려 주지 않는다', async (t) => {
  quiet(t);
  for (const dealer of WEIRD.filter(Boolean).concat('D-02', 'd-2', 'd-02 ', 'd-11', 'd-02,d-03', '이영희')) {
    const res = await ask('2026-11', `?dealer=${encodeURIComponent(dealer)}`, 'owner');
    const body = await res.text();
    assert.ok(res.status >= 400 && res.status < 500, JSON.stringify(dealer.slice(0, 30)));
    assert.deepEqual(Object.keys(JSON.parse(body)), ['error']);
    assert.ok(dealer.trim().length < 3 || !body.includes(dealer), JSON.stringify(dealer.slice(0, 30)));
    assert.equal(res.headers.get('content-disposition'), null);
  }
});

test('트롤: 딜러는 조건을 아무리 바꿔도 자기 줄 그대로다', async () => {
  const mine = await (await ask('2026-11', '', 'dealer2')).text();
  for (const query of ['?dealer=d-01', '?dealer=', '?dealer=__proto__', '?role=owner', '?dealer=d-01&role=owner&x-role=owner', '?format=json&format=csv', `?${'a=1&'.repeat(5000)}`])
    assert.equal(await (await ask('2026-11', query, 'dealer2')).text(), mine, query.slice(0, 40));
});

test('트롤: 모르는 형식은 거절한다', async (t) => {
  quiet(t);
  for (const format of ['xml', 'CSV', 'csv ', '', '__proto__', 'json,csv']) {
    const res = await ask('2026-11', `?format=${encodeURIComponent(format)}`, 'viewer');
    assert.deepEqual([res.status, (await res.json()).error.code], [400, 'format_invalid'], JSON.stringify(format));
  }
});

test('트롤: 이상한 로그인 본문은 모두 401 이고 쿠키가 없다', async () => {
  const bodies = ['', '[]', '"owner"', '1', 'true', '{', '\u0000', '{"id":"__proto__","password":"x"}', '{"id":"constructor","password":"constructor"}', '{"id":" owner","password":"owner1234"}', '{"id":"OWNER","password":"owner1234"}',
    '{"id":"owner","password":"owner1234 "}', '{"id":{"$ne":null},"password":{"$ne":null}}', `{"id":"owner","password":"${'x'.repeat(1_000_000)}"}`, '{"id":"owner","password":"owner1234","id":"dealer1"}'];
  for (const body of bodies) {
    const res = await POST(new Request('http://localhost/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body }));
    assert.equal(res.status, 401, body.slice(0, 60));
    assert.equal(res.headers.get('set-cookie'), null);
  }
});

test('트롤: 쿠키를 여러 개 보내거나 꾸며도 계정이 바뀌지 않는다', async (t) => {
  quiet(t);
  const good = (await loginCookie('dealer2')).split('; ')[0]!.slice('settlement_access='.length);
  const [head, body, signature] = good.split('.') as [string, string, string];
  const claim = (change: object) => Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), ...change })).toString('base64url');
  const status = async (cookie: string) => {
    const res = await GET(new Request('http://localhost/x', { headers: { cookie } }), { params: Promise.resolve({ month: '2026-11' }) });
    return [res.status, res.headers.get('x-viewer')];
  };
  for (const bad of ['owner', `${head}.${claim({ sub: 'owner' })}.${signature}`, `${head}.${claim({ sub: 'dealer1' })}.${signature}`, `${head}.${claim({ exp: 9_999_999_999 })}.${signature}`, `${head}..${signature}`, `${good}.${good}`, encodeURIComponent(`${good} `), 'x'.repeat(50_000)])
    assert.deepEqual(await status(`settlement_access=${bad}`), [401, null], bad.slice(0, 40));
  assert.deepEqual(await status(`a=1; xsettlement_access=owner; settlement_access=${good}; settlement_access=owner`), [200, 'dealer/d-02']);
});

test('트롤: 이름에 태그나 수식을 넣어도 CSV 는 글자로만 나간다', async () => {
  const data = oneDealer(2_000_000);
  for (const name of ['=cmd|calc!A1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) {
    data.dealers[0]!.name = name;
    const body = (await call(data, as('owner'), 'csv')).body;
    assert.ok(body.includes(`'${name}`), JSON.stringify(name));
  }
  assert.equal(typeof toCsv, 'function');
});

test('트롤: 같은 요청을 한꺼번에 많이 보내도 역할이 섞이지 않는다', async () => {
  const viewers = ACCOUNTS.filter((a) => a.role !== 'prescriber');
  const jobs = Array.from({ length: 130 }, (_, i) => viewers[i % viewers.length]!);
  const bodies = await Promise.all(jobs.map(async (a) => (await ask('2026-11', '', a.id)).json()));
  bodies.forEach((body, i) => {
    const { role, dealerId } = jobs[i]!;
    assert.equal(body.role, role);
    if (dealerId) assert.ok(body.rows.every((r: { dealerId: string }) => r.dealerId === dealerId));
    if (role !== 'owner') assert.ok(!('companyMargin' in body.totals));
  });
});

test('트롤: 이상한 주소는 없는 주소이거나 안전한 주소로 바뀐다', () => {
  for (const path of [['owner', '..', '2026-11'], ['owner', 'dashboard', 'dashboard', '2026-11'], ['OWNER', '2026-11'], ['owner ', '2026-11'], ['__proto__'], ['owner', '2026-11', ''], ['dealer', 'd-02', 'd-03', '2026-11'], ['owner', '<script>'], ['x'.repeat(10_000)]])
    assert.equal(parsePath(path), null, path.join('/').slice(0, 40));
  // 모양은 맞지만 없는 딜러는 화면이 열리고, API 가 거절한다
  assert.equal(hrefOf(parsePath(['dealer', 'd-99', '2026-11'])!), '/dealer/d-99/2026-11');
});

test('트롤: 자료가 비었거나 원본을 건드려도 확정 전 달은 안전하게 답한다', async () => {
  const empty = { pharmas: [], dealers: [], prescriptions: [], confirmed: {} };
  const body = JSON.parse((await call(empty, as('owner'))).body);
  assert.deepEqual([body.rows, body.status], [[], 'draft']);
  // 읽기만 해야 한다. 여러 번 불러도 원본이 그대로다
  const data = smallData();
  const before = JSON.stringify(data);
  for (const role of ['owner', 'accountant', 'viewer']) await call(data, as(role));
  await call(data, as('dealer', 'd-x2'), 'csv');
  assert.equal(JSON.stringify(data), before);
});
