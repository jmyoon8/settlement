import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/app/api/settlements/[month]/route.ts';
import { nextSort, sortRows, type Sort } from '../src/lib/sort.ts';
import { getSettlement } from '../src/server/api.ts';
import { issueToken } from '../src/server/session.ts';
import { loadDataset } from '../src/server/store.ts';
import { as } from './fixtures.ts';

type Row = Record<string, unknown>;
const MONTH = '2026-11';
// 실제 자료 파일을 읽기만 한다
const ask = (headers: ReturnType<typeof as>, q?: string, more: { format?: string; dealer?: string } = {}) => getSettlement({ month: MONTH, headers, q, ...more }, loadDataset);
const rowsOf = (headers: ReturnType<typeof as>, q?: string): Row[] => JSON.parse(ask(headers, q).body).rows;

test('검색: 딜러·제약사·거래처 이름으로 찾고, 합계·상세·CSV 가 모두 찾은 줄의 것이다', () => {
  const all = rowsOf(as('owner'));
  for (const [q, hit] of [
    ['이영희', (r: Row) => r.dealerName === '이영희'],
    ['한빛', (r: Row) => r.pharmaName === '한빛제약'],
    ['대구팔공', (r: Row) => String(r.hospitals).includes('대구팔공')],
    ['  이영희   한빛 ', (r: Row) => r.dealerName === '이영희' && r.pharmaName === '한빛제약'],
  ] as const) {
    const body = JSON.parse(ask(as('owner'), q).body);
    const want = all.filter(hit);
    assert.ok(want.length > 0 && want.length < all.length, q);
    assert.deepEqual(body.rows, want, q);
    for (const key of ['prescriptionAmount', 'received', 'payout', 'companyMargin']) assert.equal(body.totals[key], want.reduce((sum, r) => sum + Number(r[key]), 0), `${q} ${key}`);
    for (const p of body.total.panels) assert.equal(p.bars.reduce((sum: number, b: { amount: number }) => sum + b.amount, 0), p.total);
    const csv = ask(as('owner'), q, { format: 'csv' }).body;
    for (const r of all) if (!want.some((w) => w.dealerId === r.dealerId)) assert.ok(!csv.includes(String(r.dealerName)), `${q} ${r.dealerName}`);
  }
});

test('검색: 빈 글자는 전체, 없는 글자와 특수 문자는 오류 없이 0건이다', () => {
  for (const q of [undefined, '', '   ']) assert.equal(rowsOf(as('owner'), q).length, 25);
  for (const q of ['없는이름', '.*', '(', '%', '\\', '"<script>"', 'x'.repeat(5000)]) {
    const res = ask(as('owner'), q);
    assert.equal(res.status, 200);
    assert.deepEqual([JSON.parse(res.body).rows, JSON.parse(res.body).totals.payout], [[], 0], q.slice(0, 20));
  }
});

test('검색으로 못 보는 값을 알아낼 수 없다', () => {
  // 보기 전용은 거래처를 못 본다. 실제로 있는 거래처를 넣어도 없는 글자와 답이 같다
  const hospital = String((rowsOf(as('owner'))[0]?.hospitals as string[])[0]);
  assert.ok(rowsOf(as('accountant'), hospital).length > 0);
  assert.equal(ask(as('viewer'), hospital).body, ask(as('viewer'), '없는이름').body);
  // 금액과 수수료율로는 누구도 찾지 못한다
  for (const q of ['4901600', '42%', '충족', 'd-02']) assert.equal(rowsOf(as('owner'), q).length, 0, q);
});

test('검색해도 딜러에게는 자기 줄만 나간다', () => {
  const none = ask(as('dealer', 'd-02'), '없는이름').body;
  for (const q of ['김민수', '박정호', '새봄파마']) assert.equal(ask(as('dealer', 'd-02'), q).body, none, q);
  assert.deepEqual(rowsOf(as('dealer', 'd-02'), '한빛'), rowsOf(as('dealer', 'd-02')).filter((r) => r.pharmaName === '한빛제약'));
});

test('GET: 주소의 검색어를 넘기고 딜러 조건과 함께 쓴다', async () => {
  const res = await GET(new Request(`http://localhost/api/settlements/${MONTH}?dealer=d-02&q=${encodeURIComponent('한빛')}`, { headers: { cookie: `settlement_session=${issueToken('owner')}` } }), { params: Promise.resolve({ month: MONTH }) });
  const { rows } = await res.json();
  assert.deepEqual(rows.map((r: Row) => [r.dealerId, r.pharmaName]), [['d-02', '한빛제약']]);
});

test('소트: 칸을 누를 때마다 첫 방향 → 반대 방향 → 빠짐. 금액은 높은 것부터, 이름은 가나다부터다', () => {
  const press = (...keys: string[]) => keys.reduce<Sort[]>((list, key) => nextSort(list, key), []);
  assert.deepEqual(press('payout'), [{ key: 'payout', desc: true }]);
  assert.deepEqual(press('payout', 'payout'), [{ key: 'payout', desc: false }]);
  assert.deepEqual(press('payout', 'payout', 'payout'), []);
  assert.deepEqual(press('pharmaName'), [{ key: 'pharmaName', desc: false }]);
  // 여러 칸: 먼저 누른 칸이 1순위다. 방향을 바꿔도 순위는 그대로이고, 빠지면 뒤의 것이 당겨진다
  assert.deepEqual(press('dealerName', 'payout', 'dealerName'), [{ key: 'dealerName', desc: true }, { key: 'payout', desc: true }]);
  assert.deepEqual(press('dealerName', 'payout', 'dealerName', 'dealerName'), [{ key: 'payout', desc: true }]);
});

test('소트: 금액은 글자가 아니라 수로 견주고, 같으면 다음 칸, 그래도 같으면 원래 차례다', () => {
  const rows: Row[] = [{ n: 1, payout: 900, pharmaName: '하' }, { n: 2, payout: 10_000, pharmaName: '가' }, { n: 3, payout: 900, pharmaName: '나' }, { n: 4, payout: 0, pharmaName: '가' }];
  const order = (...sorts: [string, boolean][]) => sortRows(rows, sorts.map(([key, desc]) => ({ key, desc }))).map((r) => r.n);
  assert.deepEqual(order(['payout', true]), [2, 1, 3, 4]);
  assert.deepEqual(order(['payout', false]), [4, 1, 3, 2]);
  assert.deepEqual(order(['payout', true], ['pharmaName', false]), [2, 3, 1, 4]);
  assert.deepEqual(order(['pharmaName', false], ['payout', false]), [4, 2, 3, 1]);
  assert.equal(sortRows(rows, []), rows);
  assert.deepEqual(rows.map((r) => r.n), [1, 2, 3, 4]);
});
