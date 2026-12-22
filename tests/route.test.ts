import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { issueToken } from '../src/server/session.ts';

// 실제 자료 파일을 읽기만 한다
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
