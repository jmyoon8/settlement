import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError, type ErrorCode } from '../src/domain/errors.ts';
import { addPrescription, applyRate, confirmMonth, isMonth, settleMonth } from '../src/domain/settle.ts';
import { MONTH, oneDealer, rx, smallData } from './fixtures.ts';

const throwsCode = (fn: () => unknown, code: ErrorCode) => assert.throws(fn, (e) => e instanceof AppError && e.code === code);
const AT = new Date('2026-12-01T00:00:00.000Z');

test('한 달 정산: 딜러 × 제약사 줄마다 손으로 계산한 금액과 같다', () => {
  assert.deepEqual(settleMonth(smallData(), MONTH), {
    month: '2026-11',
    status: 'draft',
    rows: [
      { dealerId: 'd-x2', dealerName: '임꺽정', pharmaName: '알파제약', hospitals: ['바다약국'], prescriptionAmount: 400_003, thresholdMet: true, receivedRateBp: 4500, received: 180_001, dealerRateBp: 3333, payout: 133_320, companyMargin: 46_681 },
      { dealerId: 'd-x1', dealerName: '홍길동', pharmaName: '베타약품', hospitals: ['하늘의원'], prescriptionAmount: 500_000, thresholdMet: false, receivedRateBp: 4000, received: 0, dealerRateBp: 2500, payout: 0, companyMargin: 0 },
      { dealerId: 'd-x1', dealerName: '홍길동', pharmaName: '알파제약', hospitals: ['하늘의원'], prescriptionAmount: 600_001, thresholdMet: true, receivedRateBp: 4500, received: 270_000, dealerRateBp: 3000, payout: 180_000, companyMargin: 90_000 },
    ],
  });
});

for (const [name, amount, met, received, payout] of [
  ['1원 미달', 999_999, false, 0, 0],
  ['같음', 1_000_000, false, 0, 0],
  ['1원 초과', 1_000_001, true, 450_000, 300_000], // 450,000.45 · 300,000.3
] as const)
  test(`지급 기준 1,000,000원: ${name}`, () => {
    const row = settleMonth(oneDealer(amount), MONTH).rows[0];
    assert.deepEqual([row?.thresholdMet, row?.received, row?.payout, row?.companyMargin], [met, received, payout, received - payout]);
  });

test('지급 기준은 딜러 한 명이 아니라 회사 전체 합계와 비교한다', () => {
  const data = oneDealer(600_000);
  data.dealers.push({ id: 'd-x2', name: '임꺽정', kind: 'contractor', rates: { 'p-a': 2000 } });
  data.prescriptions.push(rx('r9', 'd-x2', 'p-a', '바다약국', 400_001));
  assert.deepEqual(settleMonth(data, MONTH).rows.map((r) => r.payout), [80_000, 180_000]); // 400,001×20% = 80,000.2
});

test('미확인 처방은 기준 합계에도 금액에도 들지 않는다', () => {
  const data = oneDealer(1_000_000);
  data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '유령의원', 5_000_000, { verified: false }));
  const row = settleMonth(data, MONTH).rows[0];
  assert.deepEqual([row?.prescriptionAmount, row?.payout, row?.hospitals], [1_000_000, 0, ['하늘의원']]);
});

test('다른 달 처방은 섞이지 않고, 처방이 없는 달은 빈 정산이다', () => {
  const data = oneDealer(1_000_000);
  data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 1, { month: '2026-10' }));
  assert.equal(settleMonth(data, MONTH).rows[0]?.prescriptionAmount, 1_000_000);
  assert.deepEqual(settleMonth(data, '2026-09'), { month: '2026-09', status: 'draft', rows: [] });
});

test('기준이 0원이면 1원부터 지급하고 0원 처방은 0원이다', () => {
  const data = oneDealer(0);
  data.pharmas[0]!.monthlyThreshold = 0;
  assert.deepEqual([settleMonth(data, MONTH).rows[0]?.thresholdMet, settleMonth(data, MONTH).rows[0]?.payout], [false, 0]);
  data.prescriptions[0]!.amount = 100;
  assert.deepEqual([settleMonth(data, MONTH).rows[0]?.thresholdMet, settleMonth(data, MONTH).rows[0]?.payout], [true, 30]);
});

test('수수료는 원 미만을 내린다', () => {
  assert.equal(applyRate(3, 3333), 0); // 0.9999
  assert.equal(applyRate(10_001, 9_999), 9_999); // 9,999.9999
  assert.equal(applyRate(2, 5000), 1); // 딱 떨어짐
  assert.equal(applyRate(100_000_000_000, 10_000), 100_000_000_000); // 상한
  assert.equal(applyRate(99_999_999_999, 9_999), 99_989_999_999); // 99,989,999,999.0001
  assert.equal(applyRate(1_000_000, 0), 0);
});

test('금액이 정수가 아니거나 범위를 벗어나면 멈춘다', () => {
  for (const amount of [-1, 0.5, 100_000_000_001, Number.NaN]) throwsCode(() => settleMonth(oneDealer(amount), MONTH), 'amount_out_of_range');
  throwsCode(() => settleMonth(oneDealer(100_000_000_000, 1), MONTH), 'amount_out_of_range'); // 합계가 상한을 1원 넘음
  for (const rate of [-1, 0.5, 10_001]) throwsCode(() => applyRate(1, rate), 'data_invalid');
});

test('딜러 율이 없거나 받는 율보다 크면 멈추고, 같으면 회사 수익이 0원이다', () => {
  const data = oneDealer(1_000_001);
  data.dealers[0]!.rates = {};
  throwsCode(() => settleMonth(data, MONTH), 'dealer_rate_missing');
  data.dealers[0]!.rates = { 'p-a': 4501 };
  throwsCode(() => settleMonth(data, MONTH), 'rate_inverted');
  data.dealers[0]!.rates = { 'p-a': 4500 };
  assert.equal(settleMonth(data, MONTH).rows[0]?.companyMargin, 0);
});

test('달 형식: 01~12 만 받는다', () => {
  for (const ok of ['2026-01', '2026-12']) assert.equal(isMonth(ok), true);
  for (const bad of ['', '2026-00', '2026-13', '2026-1', '2026/11', ' 2026-11', '2026-11\n', '__proto__']) {
    assert.equal(isMonth(bad), false, JSON.stringify(bad));
    throwsCode(() => settleMonth(smallData(), bad), 'month_invalid');
  }
});

test('확정한 뒤에는 처방·율·기준·이름이 바뀌어도 금액이 그대로다', () => {
  const confirmed = confirmMonth(smallData(), MONTH, AT);
  confirmed.prescriptions[0]!.amount = 9_000_000;
  confirmed.prescriptions.push(rx('r9', 'd-x2', 'p-a', '바다약국', 7_000_000));
  confirmed.pharmas[0]!.receivedRateBp = 9000;
  confirmed.pharmas[0]!.monthlyThreshold = 99_000_000;
  confirmed.dealers[0]!.rates['p-a'] = 1;
  confirmed.dealers[0]!.name = '바뀐이름';
  const after = settleMonth(confirmed, MONTH);
  assert.deepEqual([after.status, after.confirmedAt], ['confirmed', '2026-12-01T00:00:00.000Z']);
  assert.deepEqual(after.rows.map((r) => [r.dealerName, r.received, r.payout, r.companyMargin]), [
    ['임꺽정', 180_001, 133_320, 46_681],
    ['홍길동', 0, 0, 0],
    ['홍길동', 270_000, 180_000, 90_000],
  ]);
  assert.throws(() => {
    after.rows[0]!.payout = 1; // 사본은 얼려 두어 고칠 수 없다
  }, TypeError);
});

test('이미 확정한 달은 다시 확정하거나 처방을 더할 수 없고, 다른 달은 된다', () => {
  const confirmed = confirmMonth(smallData(), MONTH, AT);
  throwsCode(() => confirmMonth(confirmed, MONTH, AT), 'month_confirmed');
  throwsCode(() => addPrescription(confirmed, rx('r9', 'd-x1', 'p-a', '하늘의원', 1)), 'month_confirmed');
  assert.equal(addPrescription(confirmed, rx('r9', 'd-x1', 'p-a', '하늘의원', 1, { month: '2026-12' })).prescriptions.length, 5);
  const december = addPrescription(confirmed, rx('r9', 'd-x1', 'p-a', '하늘의원', 1, { month: '2026-12' }));
  assert.equal(confirmMonth(december, '2026-12', AT).confirmed['2026-12']?.status, 'confirmed');
});

test('정산 줄이 없는 달은 확정할 수 없다', () => {
  throwsCode(() => confirmMonth(smallData(), '2026-12', AT), 'month_empty');
  const unverifiedOnly = oneDealer();
  unverifiedOnly.prescriptions.push(rx('r9', 'd-x1', 'p-a', '유령의원', 1, { verified: false }));
  throwsCode(() => confirmMonth(unverifiedOnly, MONTH, AT), 'month_empty');
});

test('지급 기준이 0 이상 정수가 아니면 멈춘다', () => {
  for (const bad of [undefined, null, '1000000', -1, 0.5, Number.NaN, 2 ** 53]) {
    const data = oneDealer(1_000_001);
    Object.assign(data.pharmas[0]!, { monthlyThreshold: bad });
    throwsCode(() => settleMonth(data, MONTH), 'data_invalid');
  }
});

test('수수료율은 기준을 못 채운 제약사의 줄에서도 0~10000 정수만 받는다', () => {
  // 처방 1,000,000 은 기준과 같아 미충족, 1,000,001 은 충족
  for (const amount of [1_000_000, 1_000_001]) {
    for (const [received, dealer] of [[4500, -5], [4500, 0.5], [10_001, 3000], [4500.5, 3000]] as const) {
      const data = oneDealer(amount);
      data.pharmas[0]!.receivedRateBp = received;
      data.dealers[0]!.rates['p-a'] = dealer;
      assert.throws(() => settleMonth(data, MONTH), { code: 'data_invalid' }, `${amount} ${received}/${dealer}`);
    }
    const edge = oneDealer(amount);
    edge.pharmas[0]!.receivedRateBp = 10_000;
    edge.dealers[0]!.rates['p-a'] = 0;
    const row = settleMonth(edge, MONTH).rows[0]!;
    assert.deepEqual([row.received, row.payout, row.companyMargin], amount === 1_000_000 ? [0, 0, 0] : [1_000_001, 0, 1_000_001]);
  }
});

test('거래처가 빠지거나 빈 글자인 처방은 정산하지도 더하지도 않고 멈춘다', () => {
  for (const hospital of ['', ' ', undefined, null, 7]) {
    const data = oneDealer(1_000_001);
    const bad = { ...data.prescriptions[0]!, id: 'r9', hospital: hospital as string };
    assert.throws(() => addPrescription(data, bad), { code: 'data_invalid' }, `더하기 ${hospital}`);
    data.prescriptions.push(bad);
    assert.throws(() => settleMonth(data, MONTH), { code: 'data_invalid' }, `정산 ${hospital}`);
  }
});

test('확인 여부가 참·거짓이 아니면 멈춘다', () => {
  for (const bad of ['false', 'true', 1, 0, null, undefined]) {
    const data = oneDealer(1_000_001);
    Object.assign(data.prescriptions[0]!, { verified: bad });
    throwsCode(() => settleMonth(data, MONTH), 'data_invalid');
  }
});
