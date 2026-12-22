import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { confirmMonth, settleMonth } from '../src/domain/settle.ts';
import type { Dataset, SettlementRow } from '../src/domain/types.ts';
import { getDashboard, getSettlement } from '../src/server/api.ts';
import { loadDataset, saveConfirmed } from '../src/server/store.ts';
import { as, call, MONTH, rx, smallData } from './fixtures.ts';

const invalid = { name: 'AppError', code: 'data_invalid' };
const files = (t: TestContext, data: Dataset = smallData()) => {
  const dir = mkdtempSync(join(tmpdir(), 'settlement-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [seed, confirmed] = [join(dir, 'seed.json'), join(dir, 'confirmed.json')];
  const { confirmed: snapshots, ...rest } = data;
  writeFileSync(seed, JSON.stringify(rest));
  writeFileSync(confirmed, JSON.stringify(snapshots));
  return { dir, seed, confirmed, load: () => loadDataset(seed, confirmed) };
};

// 정합성: 숫자가 서로 맞지 않으면 답하지 않는다
test('정합성: 같은 처방이 두 번 들어오면 두 번 지급하지 않고 멈춘다', () => {
  const data = smallData();
  data.prescriptions.push({ ...data.prescriptions[0]! });
  assert.throws(() => settleMonth(data, MONTH), invalid);
});

test('정합성: 달 형식이 틀린 처방을 조용히 빼지 않고 멈춘다', () => {
  for (const month of ['2026-1', '2026-13', '2026/11', '']) {
    const data = smallData();
    data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 10_000, { month }));
    assert.throws(() => settleMonth(data, MONTH), invalid, month);
  }
});

test('정합성: 딜러나 제약사의 ID 가 겹치면 아무 율이나 고르지 않고 멈춘다', () => {
  const dealers = smallData();
  dealers.dealers.push({ ...dealers.dealers[0]!, rates: { 'p-a': 100, 'p-b': 100 } });
  assert.throws(() => settleMonth(dealers, MONTH), invalid);
  const pharmas = smallData();
  pharmas.pharmas.push({ ...pharmas.pharmas[0]!, receivedRateBp: 9000 });
  assert.throws(() => settleMonth(pharmas, MONTH), invalid);
});

// 확정 사본에는 제약사 ID 가 없어, 이름이 같으면 정상인 두 줄이 겹친 줄로 읽힌다
const samePharmaNames = () => {
  const data = smallData();
  data.pharmas = ['p-1', 'p-2'].map((id) => ({ id, name: '알파제약', receivedRateBp: 3000, monthlyThreshold: 0 }));
  data.dealers = [{ ...data.dealers[0]!, rates: { 'p-1': 2000, 'p-2': 2000 } }];
  data.prescriptions = ['p-1', 'p-2'].map((id) => rx(`r-${id}`, data.dealers[0]!.id, id, '하늘의원', 10_000));
  return data;
};

test('정합성: 이름이 같은 제약사가 둘이면 계산하지 않고 멈춘다', () => {
  assert.throws(() => settleMonth(samePharmaNames(), MONTH), invalid);
});

test('정합성: 다시 읽지 못할 사본은 확정하지 않는다', () => {
  assert.throws(() => confirmMonth(samePharmaNames(), MONTH, new Date('2026-12-01T00:00:00Z')), invalid);
});

test('정합성: 이미 확정한 달은 나중에 제약사 이름이 겹쳐도 그대로 나온다', (t) => {
  const { confirmed } = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
  const data = files(t, { ...samePharmaNames(), confirmed }).load();
  assert.deepEqual(settleMonth(data, MONTH), confirmed[MONTH]);
  assert.throws(() => settleMonth(data, '2026-12'), invalid);
});

test('정합성: 처방이 들어온 차례가 달라도 결과는 글자 하나까지 같다. 이름이 같은 딜러의 줄도 섞이지 않는다', () => {
  const data = smallData();
  for (const d of data.dealers) d.name = '김철수';
  data.dealers[1]!.rates['p-b'] = 2000;
  data.prescriptions.push(rx('r5', 'd-x2', 'p-b', '바다약국', 1));
  const first = JSON.stringify(settleMonth(data, MONTH));
  assert.deepEqual(settleMonth(data, MONTH).rows.map((r) => r.dealerId), ['d-x1', 'd-x1', 'd-x2', 'd-x2']);
  assert.equal(JSON.stringify(settleMonth({ ...data, prescriptions: data.prescriptions.toReversed() }, MONTH)), first);
});

test('정합성: 확정 사본의 숫자가 서로 맞지 않으면 내보내지 않는다', (t) => {
  const good = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
  const broken: [string, (s: Dataset['confirmed'][string]) => void][] = [
    ['지급액 1원', (s) => { s.rows[0]!.payout += 1; }],
    ['회사 수익 1원', (s) => { s.rows[0]!.companyMargin -= 1; }],
    ['미충족인데 지급', (s) => { Object.assign(s.rows.find((r) => !r.thresholdMet)!, { received: 10, payout: 4, companyMargin: 6 }); }],
    ['음수', (s) => { Object.assign(s.rows[0]!, { payout: -1, companyMargin: s.rows[0]!.received + 1 }); }],
    ['다른 달', (s) => { s.month = '2026-10'; }],
    ['확정 전 상태', (s) => { s.status = 'draft'; }],
    ['같은 줄 두 번', (s) => { s.rows.push(s.rows[0]!); }],
  ];
  for (const [name, breakIt] of broken) {
    const data = structuredClone(good);
    breakIt(data.confirmed[MONTH]!);
    assert.throws(files(t, data).load, invalid, name);
  }
  assert.doesNotThrow(files(t, good).load);
});

// rows[0] 임꺽정·알파제약: 400,003 × 45% = 180,001 / × 33.33% = 133,320 / 회사 수익 46,681. rows[1] 은 기준 미충족인 홍길동·베타약품
const tampered: [string, (s: Dataset['confirmed'][string]) => void][] = [
  ['지급액 1원을 회사 수익에서 옮김', (s) => { Object.assign(s.rows[0]!, { payout: 133_321, companyMargin: 46_680 }); }],
  ['받은 돈과 회사 수익을 1원씩 올림', (s) => { Object.assign(s.rows[0]!, { received: 180_002, companyMargin: 46_682 }); }],
  ['제약사 율만 1bp 바꿈', (s) => { s.rows[0]!.receivedRateBp = 4501; }],
  ['딜러 율만 1bp 바꿈', (s) => { s.rows[0]!.dealerRateBp = 3332; }],
  ['처방 금액만 바꿈', (s) => { s.rows[0]!.prescriptionAmount = 500_000; }],
  ['처방 금액이 상한을 1원 넘음', (s) => { s.rows[1]!.prescriptionAmount = 100_000_000_001; }],
  ['미충족 줄의 율이 범위 밖', (s) => { s.rows[1]!.dealerRateBp = -1; }],
  ['미충족 줄을 충족으로 바꿈', (s) => { s.rows[1]!.thresholdMet = true; }],
  ['줄이 0개', (s) => { s.rows = []; }],
  ['같은 딜러·제약사 줄이 거래처만 다르게 겹침', (s) => { s.rows.push({ ...s.rows[0]!, hospitals: ['다른의원'] }); }],
];
for (const [name, breakIt] of tampered)
  test(`정합성: 손댄 확정 사본은 내보내지 않는다 — ${name}`, (t) => {
    const data = structuredClone(confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z')));
    breakIt(data.confirmed[MONTH]!);
    assert.throws(files(t, data).load, invalid);
  });

test('정합성: 확정 사본에 나중에 생긴 칸이 없으면 그 칸의 검사만 건너뛴다', (t) => {
  for (const field of ['hospitals', 'receivedRateBp', 'dealerRateBp', 'thresholdMet'] as const) {
    const data = structuredClone(confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z')));
    for (const row of data.confirmed[MONTH]!.rows as Partial<SettlementRow>[]) delete row[field];
    assert.doesNotThrow(files(t, data).load, field);
  }
});

test('정합성: 정산 API 와 대시보드 API 는 어느 역할에게나 같은 합계를 말한다', () => {
  for (const headers of [as('owner'), as('accountant'), as('viewer'), as('dealer', 'd-x1')]) {
    const data = smallData();
    const list = JSON.parse(call(data, headers).body);
    const board = JSON.parse(getDashboard({ month: MONTH, headers }, () => data).body);
    for (const p of [...board.panels, ...list.total.panels]) assert.equal(p.total, list.totals[p.key]);
    assert.deepEqual([board.status, board.count, board.focus], [list.status, list.rows.length, list.focus]);
    for (const key of Object.keys(list.totals)) assert.equal(list.rows.reduce((n: number, r: Record<string, number>) => n + (r[key] ?? 0), 0), list.totals[key]);
  }
});

// 불변성: 함께 쓰는 자료는 누구도 바꿀 수 없다
test('불변성: 파일에서 읽은 자료와 계산 결과는 얼어 있다', (t) => {
  const { load } = files(t, confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z')));
  const data = load();
  assert.throws(() => { data.confirmed[MONTH]!.rows[0]!.payout = 0; }, TypeError);
  assert.throws(() => { data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 1)); }, TypeError);
  assert.throws(() => { data.dealers[0]!.rates['p-a'] = 1; }, TypeError);
});

test('불변성: 확정 기록은 한 번에 바뀐다. 저장에 실패하면 예전 기록이 그대로 남는다', (t) => {
  const { dir, confirmed, load } = files(t);
  const before = readFileSync(confirmed, 'utf8');
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => saveConfirmed(circular as never, confirmed));
  assert.equal(readFileSync(confirmed, 'utf8'), before);
  saveConfirmed(confirmMonth(load(), MONTH, new Date('2026-12-01T00:00:00Z')).confirmed, confirmed);
  assert.equal(load().confirmed[MONTH]?.status, 'confirmed');
  assert.deepEqual(readdirSync(dir).toSorted(), ['confirmed.json', 'seed.json']);
});

// 최적화: 바뀌지 않은 자료는 다시 읽지 않고, 바뀌면 바로 알아챈다
test('최적화: 파일이 그대로면 같은 자료를 쓰고, 바뀌면 다음 요청에서 바로 다시 읽는다', (t) => {
  const { seed, confirmed, load } = files(t);
  const ask = () => JSON.parse(getSettlement({ month: MONTH, headers: as('owner') }, load).body);
  const first = load();
  assert.equal(load(), first);
  assert.equal(ask().totals.payout, 313_320);

  const next = smallData();
  next.prescriptions[0]!.amount = 600_011; // 글자 수가 같은 값으로 바꿔도 알아챈다
  writeFileSync(seed, JSON.stringify(next));
  assert.notEqual(load(), first);
  assert.equal(ask().totals.payout, 313_323);

  saveConfirmed(confirmMonth(load(), MONTH, new Date('2026-12-01T00:00:00Z')).confirmed, confirmed);
  assert.equal(ask().status, 'confirmed');
});

test('최적화: 파일이 깨지면 앞에 읽어 둔 값으로 답하지 않고 멈춘다', (t) => {
  const { confirmed, load } = files(t);
  load();
  writeFileSync(confirmed, '{');
  assert.throws(load, invalid);
  rmSync(confirmed);
  assert.throws(load, invalid);
});

test('최적화: 처방 10만 건도 한 번 계산한 뒤에는 바로 답한다', (t) => {
  const dealers = Array.from({ length: 200 }, (_, i) => ({ id: `d-${i}`, name: `딜러${i}`, kind: 'employee' as const, rates: { p: 1000 } }));
  const prescriptions = Array.from({ length: 100_000 }, (_, i) => rx(`r${i}`, `d-${i % 200}`, 'p', `의원${i % 50}`, 1000 + (i % 7)));
  const { load } = files(t, { pharmas: [{ id: 'p', name: '알파제약', receivedRateBp: 4000, monthlyThreshold: 1 }], dealers, prescriptions, confirmed: {} });
  const time = () => {
    const at = performance.now();
    const { body } = getSettlement({ month: MONTH, headers: as('viewer') }, load);
    return [performance.now() - at, body] as const;
  };
  const [cold, first] = time();
  const [warm, second] = time();
  assert.equal(second, first);
  assert.equal(JSON.parse(first).rows.length, 200);
  t.diagnostic(`처음 ${cold.toFixed(1)}ms, 다음 ${warm.toFixed(1)}ms`);
  assert.ok(warm < cold / 3, `처음 ${cold}ms, 다음 ${warm}ms`);
});
