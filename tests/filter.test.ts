import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSettlement, type ApiRequest } from '../src/server/api.ts';
import { readSeed } from '../src/server/setup.ts';
import { as } from './fixtures.ts';

// 여러 조건: 같은 칸끼리는 「또는」, 다른 칸끼리는 「그리고」. 실제 자료 파일을 읽기만 한다
type Row = Record<string, unknown>;
const MONTH = '2026-11';
type Filter = Pick<ApiRequest, 'dealer' | 'pharma' | 'met' | 'q' | 'format'>;
const seed = readSeed();
const ask = (headers: ReturnType<typeof as>, filter: Filter = {}) => getSettlement({ month: MONTH, headers, ...filter }, () => seed);
const read = async (headers: ReturnType<typeof as>, filter: Filter = {}) => JSON.parse((await ask(headers, filter)).body);

test('필터: 고른 조건을 모두 채운 줄만 남고 합계·CSV 도 그 줄의 것이다', async () => {
  const all: Row[] = (await read(as('owner'))).rows;
  for (const [filter, hit] of [
    [{ dealer: ['d-01', 'd-02'] }, (r: Row) => ['d-01', 'd-02'].includes(String(r.dealerId))],
    [{ pharma: ['한빛제약', '라온제약'] }, (r: Row) => ['한빛제약', '라온제약'].includes(String(r.pharmaName))],
    [{ met: 'no' }, (r: Row) => r.thresholdMet === false],
    [{ met: 'yes' }, (r: Row) => r.thresholdMet === true],
    [{ dealer: ['d-01', 'd-03'], pharma: ['누리바이오', '라온제약'], met: 'yes', q: '누리' }, (r: Row) => ['d-01', 'd-03'].includes(String(r.dealerId)) && r.pharmaName === '누리바이오' && r.thresholdMet === true],
  ] as [Filter, (r: Row) => boolean][]) {
    const name = JSON.stringify(filter);
    const body = await read(as('owner'), filter);
    const want = all.filter(hit);
    assert.ok(want.length > 0 && want.length < all.length, name);
    assert.deepEqual(body.rows, want, name);
    for (const key of ['prescriptionAmount', 'received', 'payout', 'companyMargin']) assert.equal(body.totals[key], want.reduce((sum, r) => sum + Number(r[key]), 0), name);
    // 머리글과 아래 안내 줄 수는 같으므로 줄 수의 차이가 줄어든 정산 수와 같다
    const lines = async (f: Filter) => (await ask(as('owner'), { ...f, format: 'csv' })).body.split('\r\n').length;
    assert.equal(await lines({}) - await lines(filter), all.length - want.length, name);
  }
});

test('필터: 빈 조건은 전체, 없는 값은 0건, 모르는 딜러는 거절한다', async () => {
  assert.equal((await read(as('owner'), { dealer: [], pharma: [], met: '' })).rows.length, 25);
  assert.equal((await read(as('owner'), { dealer: [''], pharma: [''] })).rows.length, 25);
  assert.equal((await read(as('owner'), { pharma: ['없는제약'] })).rows.length, 0);
  assert.equal((await read(as('owner'), { met: 'maybe' })).rows.length, 0);
  assert.equal((await ask(as('owner'), { dealer: ['d-01', 'd-99'] })).status, 403);
});

test('필터로 못 보는 값을 알아낼 수 없다', async () => {
  // 보기 전용은 지급 기준을 못 본다. 걸러 주면 어느 줄이 미충족인지 드러난다
  for (const met of ['yes', 'no', 'maybe']) assert.equal((await ask(as('viewer'), { met })).body, (await ask(as('viewer'))).body);
  // 딜러는 남의 ID 를 넣어도 자기 줄이고, 남이 거래하는 제약사는 없는 제약사와 답이 같다
  assert.equal((await ask(as('dealer', 'd-02'), { dealer: ['d-01', 'd-99'] })).body, (await ask(as('dealer', 'd-02'))).body);
  assert.equal((await ask(as('dealer', 'd-02'), { pharma: ['새봄파마'] })).body, (await ask(as('dealer', 'd-02'), { pharma: ['없는제약'] })).body);
});

test('고를 수 있는 값: 조건을 걸어도 그 달의 전체이고, 딜러에게는 자기 제약사만 있다', async () => {
  const { options } = await read(as('owner'));
  assert.equal(options.dealers.length, 10);
  assert.deepEqual(options.dealers.find((d: { id: string }) => d.id === 'd-02'), { id: 'd-02', name: '이영희' });
  assert.equal(options.pharmas.length, 6);
  assert.deepEqual((await read(as('owner'), { dealer: ['d-01'], q: '누리', met: 'yes' })).options, options);
  // 보기 전용은 거래처를 못 보므로 그 칸만 없다
  assert.deepEqual((await read(as('viewer'))).options, { dealers: options.dealers, pharmas: options.pharmas });
  const mine = await read(as('dealer', 'd-02'));
  assert.deepEqual(mine.options.dealers, [{ id: 'd-02', name: '이영희' }]);
  assert.deepEqual(mine.options.pharmas, [...new Set(mine.rows.map((r: Row) => r.pharmaName))]);
});

test('줄인 결과는 전체로 읽히지 않는다: 파일 이름에 남고, 알림 글은 그 달 전체의 것이다', async () => {
  const name = async (filter: Filter) => /filename="(.*)"/.exec((await ask(as('owner'), { ...filter, format: 'csv' })).headers['content-disposition'] ?? '')?.[1];
  assert.equal(await name({}), 'settlement-2026-11-owner.csv');
  assert.equal(await name({ dealer: ['d-01', 'd-02'] }), 'settlement-2026-11-owner-d-01-d-02.csv');
  for (const filter of [{ pharma: ['한빛제약'] }, { met: 'no' }, { q: '누리' }]) assert.equal(await name(filter), 'settlement-2026-11-owner-filtered.csv');
  assert.equal(await name({ dealer: 'd-01', met: 'yes' }), 'settlement-2026-11-owner-d-01-filtered.csv');
  // 쓰이지 않는 조건은 이름에도 없다. 보기 전용에게 met 이 먹힌 것처럼 보이지 않는다
  assert.equal(await name({ q: '  ', pharma: [''] }), 'settlement-2026-11-owner.csv');
  assert.match((await ask(as('viewer'), { met: 'no', format: 'csv' })).headers['content-disposition'] ?? '', /viewer\.csv"$/);
  assert.equal((await read(as('owner'), { q: '없는이름' })).notification, (await read(as('owner'))).notification);
});

test('같은 조건을 여러 번 보내도 한 번 보낸 것과 같다', async () => {
  for (const format of ['json', 'csv']) assert.deepEqual(await ask(as('owner'), { dealer: Array(1000).fill('d-01'), format }), await ask(as('owner'), { dealer: 'd-01', format }));
});

test('로그: 보낸 글자로 가짜 로그 줄을 만들 수 없다', async () => {
  const lines: string[] = [];
  await getSettlement({ month: MONTH, headers: as('owner'), dealer: 'd-99\n[settlement] ok' }, () => seed, (line) => lines.push(line));
  assert.equal(lines.length, 1);
  assert.ok(!lines[0]?.includes('\n'));
});
