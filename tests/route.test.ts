import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET as DASHBOARD } from '../src/app/api/dashboard/[month]/route.ts';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import type { Dashboard } from '../src/lib/settlement-api.ts';
import { issueToken } from '../src/server/session.ts';
import { seededApp } from './db.ts';
import { MONTH } from './fixtures.ts';

seededApp();

type Row = Record<string, unknown>;
const get = (id: string, query = '') =>
  GET(new Request(`http://localhost/api/settlements/2026-11${query}`, { headers: { cookie: `settlement_session=${issueToken(id)}` } }), { params: Promise.resolve({ month: '2026-11' }) });

test('GET: 계정의 역할·딜러 ID 와 요청의 형식을 그대로 넘긴다', async () => {
  const json = await get('dealer2');
  assert.equal(json.status, 200);
  const body = await json.json();
  assert.deepEqual([body.month, body.role, body.totals.payout], ['2026-11', 'dealer', 1_236_192]);

  const one = await (await get('viewer', '?dealer=d-02')).json();
  assert.deepEqual([one.rows.length, one.totals.payout], [3, 1_236_192]);

  const csv = await get('viewer', '?format=csv');
  assert.deepEqual(Object.fromEntries(csv.headers), {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': 'attachment; filename="settlement-2026-11-viewer.csv"',
    'cache-control': 'no-store',
    'x-viewer': 'viewer',
  });
});

test('GET: 주소에 여러 번 적은 조건을 모두 넘긴다', async () => {
  const query = new URLSearchParams([['dealer', 'd-01'], ['dealer', 'd-02'], ['pharma', '한빛제약'], ['pharma', '누리바이오'], ['met', 'yes']]);
  const res = await GET(new Request(`http://localhost/api/settlements/${MONTH}?${query}`, { headers: { cookie: `settlement_session=${issueToken('owner')}` } }), { params: Promise.resolve({ month: MONTH }) });
  const { rows } = await res.json();
  assert.ok(rows.length >= 2);
  assert.ok(rows.every((r: Row) => ['d-01', 'd-02'].includes(String(r.dealerId)) && r.pharmaName === '누리바이오' && r.thresholdMet === true));
});

test('GET: 주소의 검색어를 넘기고 딜러 조건과 함께 쓴다', async () => {
  const res = await GET(new Request(`http://localhost/api/settlements/${MONTH}?dealer=d-02&q=${encodeURIComponent('한빛')}`, { headers: { cookie: `settlement_session=${issueToken('owner')}` } }), { params: Promise.resolve({ month: MONTH }) });
  const { rows } = await res.json();
  assert.deepEqual(rows.map((r: Row) => [r.dealerId, r.pharmaName]), [['d-02', '한빛제약']]);
});

const live = async (id: string | null, month = MONTH, query = '', extra: Record<string, string> = {}) => {
  const headers: Record<string, string> = id ? { ...extra, cookie: `settlement_session=${issueToken(id)}` } : extra;
  return DASHBOARD(new Request(`http://localhost/api/dashboard/${month}${query}`, { headers }), { params: Promise.resolve({ month }) });
};

test('대시보드 API: 로그인하지 않으면 거절하고, 계정마다 자기 것만 받는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await live(null)).status, 401);
  for (const { id, role, dealerId } of ACCOUNTS) {
    const res = await live(id);
    const body: Dashboard = await res.json();
    assert.deepEqual([res.status, body.role, res.headers.get('x-viewer')], [200, role, dealerId ? `dealer/${dealerId}` : role], id);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const mine = await (await live('dealer2')).text();
  for (const query of ['?dealer=d-01', '?role=owner', '?format=csv']) assert.equal(await (await live('dealer2', MONTH, query)).text(), mine);
  for (const month of ['2026-13', '__proto__', '']) assert.equal((await live('owner', month)).status, 400);
});

test('대시보드 API: 요청 헤더로 역할이나 딜러를 속여도 로그인한 계정의 것만 준다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const mine = await (await live('dealer2')).text();
  assert.equal(JSON.parse(mine).role, 'dealer');
  for (const fake of [{ 'x-role': 'owner' }, { 'x-dealer-id': 'd-01' }, { 'x-role': 'dealer', 'x-dealer-id': 'd-01' }] as Record<string, string>[]) {
    const res = await live('dealer2', MONTH, '', fake);
    assert.deepEqual([res.status, res.headers.get('x-viewer')], [200, 'dealer/d-02'], JSON.stringify(fake));
    assert.equal(await res.text(), mine);
    assert.equal((await live(null, MONTH, '', fake)).status, 401);
  }
});
