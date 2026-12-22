import assert from 'node:assert/strict';
import { test } from 'node:test';
import { project } from '../src/domain/policy.ts';
import { confirmMonth, settleMonth } from '../src/domain/settle.ts';
import type { Settlement, SettlementRow, Viewer } from '../src/domain/types.ts';
import { getDashboard, viewJson } from '../src/server/api.ts';
import { toCsv } from '../src/views/csv.ts';
import { as, call, MONTH, smallData } from './fixtures.ts';

// 역할마다 나가야 하는 칸을 구현과 따로 적어 둔다. 공개 표에 칸을 잘못 열거나 닫으면 여기서 실패한다.
const EXPECTED = {
  owner: {
    headers: as('owner'),
    viewer: { role: 'owner' },
    fields: ['dealerId', 'dealerName', 'pharmaName', 'hospitals', 'prescriptionAmount', 'thresholdMet', 'receivedRateBp', 'received', 'dealerRateBp', 'payout', 'companyMargin'],
    labels: ['딜러 ID', '딜러', '제약사', '거래처', '처방 금액', '지급 기준', '제약사 수수료율', '받은 수수료', '딜러 수수료율', '딜러 지급액', '회사 수익'],
    totals: { prescriptionAmount: 1_500_004, received: 450_001, payout: 313_320, companyMargin: 136_681 },
    hidden: [],
  },
  accountant: {
    headers: as('accountant'),
    viewer: { role: 'accountant' },
    fields: ['dealerId', 'dealerName', 'pharmaName', 'hospitals', 'prescriptionAmount', 'thresholdMet', 'receivedRateBp', 'received', 'dealerRateBp', 'payout'],
    labels: ['딜러 ID', '딜러', '제약사', '거래처', '처방 금액', '지급 기준', '제약사 수수료율', '받은 수수료', '딜러 수수료율', '딜러 지급액'],
    totals: { prescriptionAmount: 1_500_004, received: 450_001, payout: 313_320 },
    hidden: ['회사 수익', 'companyMargin', '46681', '46,681', '90000', '90,000', '136681', '136,681'],
  },
  viewer: {
    headers: as('viewer'),
    viewer: { role: 'viewer' },
    fields: ['dealerId', 'dealerName', 'pharmaName', 'payout'],
    labels: ['딜러 ID', '딜러', '제약사', '딜러 지급액'],
    totals: { payout: 313_320 },
    hidden: ['회사 수익', '수수료율', '받은 수수료', '처방', '거래처', '지급 기준', '하늘의원', '바다약국', '%', '3333', '4500', '180001', '180,001', '270000', '270,000', '400003', '400,003', '600,001', '46,681', '90,000'],
  },
  dealer: {
    headers: as('dealer', 'd-x1'),
    viewer: { role: 'dealer', dealerId: 'd-x1' },
    fields: ['dealerId', 'dealerName', 'pharmaName', 'hospitals', 'prescriptionAmount', 'thresholdMet', 'dealerRateBp', 'payout'],
    labels: ['딜러 ID', '딜러', '제약사', '거래처', '처방 금액', '지급 기준', '딜러 수수료율', '받을 금액'],
    totals: { prescriptionAmount: 1_100_001, payout: 180_000 },
    // 앞은 다른 딜러의 것, 뒤는 회사가 남기는 것
    hidden: ['임꺽정', 'd-x2', '바다약국', '3333', '33.33%', '400003', '400,003', '133320', '133,320', '313,320', '1,000,004', '회사 수익', '받은 수수료', '제약사 수수료율', '4500', '45%', '270000', '270,000', '90000', '90,000', '136,681'],
  },
} as const satisfies Record<string, { headers: object; viewer: Viewer; fields: string[]; labels: string[]; totals: object; hidden: string[] }>;

const roles = Object.entries(EXPECTED);
/** 응답이 알리는 「누구의 값인지」 */
const who = (h: Record<string, string | undefined>) => [h['x-role'], h['x-dealer-id']].filter(Boolean).join('/');

for (const [role, want] of roles) {
  test(`${role}: JSON 에 정한 칸만 있다`, async () => {
    const res = await call(smallData(), want.headers);
    const body = JSON.parse(res.body);
    assert.equal(res.status, 200);
    assert.deepEqual(res.headers, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-viewer': who(want.headers) });
    // 확정할 때 쓰는 판과 미확인 건수는 대표에게만 있다
    assert.deepEqual(Object.keys(body), ['month', 'status', 'role', 'focus', 'columns', 'rows', 'totals', 'total', 'options', 'notification', ...(role === 'owner' ? ['version', 'unverifiedCount'] : [])]);
    assert.deepEqual(body.columns, want.fields.map((key, i) => ({ key, label: want.labels[i] })));
    assert.equal(body.rows.length, role === 'dealer' ? 2 : 3);
    for (const row of body.rows) assert.deepEqual(Object.keys(row), [...want.fields, 'basis', 'steps']);
    assert.deepEqual(body.totals, want.totals);
  });

  test(`${role}: CSV 머리줄이 정한 칸과 같다`, async () => {
    const res = await call(smallData(), want.headers, 'csv');
    assert.deepEqual(res.headers, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="settlement-2026-11-${role}.csv"`,
      'cache-control': 'no-store',
      'x-viewer': who(want.headers),
    });
    assert.equal(res.body.split('\r\n')[0], `﻿${[...want.labels, '계산 근거'].join(',')}`);
  });

  for (const status of ['확정 전', '확정 뒤'])
    test(`${role}: 숨긴 값이 JSON·CSV·알림 글자 어디에도 없다(${status})`, async () => {
      const data = status === '확정 전' ? smallData() : confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
      const json = (await call(data, want.headers)).body;
      for (const [where, text] of Object.entries({ json, csv: (await call(data, want.headers, 'csv')).body, notification: JSON.parse(json).notification, dashboard: (await getDashboard({ month: MONTH, headers: want.headers }, () => data)).body }))
        for (const secret of want.hidden) assert.ok(!text.includes(secret), `${where} 에 ${secret}`);
    });

  test(`${role}: 공개 표에 없는 새 칸이 계산 결과에 생겨도 나가지 않는다`, () => {
    const clean = settleMonth(smallData(), MONTH);
    const leaky = {
      ...clean,
      secretTotal: 987_654_321,
      rows: clean.rows.map((r) => ({ ...r, secretBonus: 987_654_321, secretMemo: '몰래메모' }) as SettlementRow),
    } as Settlement;
    const view = project(leaky, want.viewer);
    assert.deepEqual(view.rows.map((r) => Object.keys(r)), view.rows.map(() => [...want.fields]));
    for (const text of [JSON.stringify(view), JSON.stringify(viewJson(view)), toCsv(view)])
      for (const secret of ['secret', '987654321', '987,654,321', '몰래메모']) assert.ok(!text.includes(secret), secret);
    assert.equal(toCsv(view), toCsv(project(clean, want.viewer)));
  });
}

const bases = async (headers: Record<string, string | undefined>) => JSON.parse((await call(smallData(), headers)).body).rows.map((r: { basis: string }) => r.basis);
const notice = async (headers: Record<string, string | undefined>) => JSON.parse((await call(smallData(), headers)).body).notification;

test('근거 문장은 역할이 보는 칸으로만 쓴다', async () => {
  assert.deepEqual(await bases(as('owner')), [
    '처방 금액 400,003원 × 제약사 수수료율 45% = 받은 수수료 180,001원. 처방 금액 400,003원 × 딜러 수수료율 33.33% = 딜러 지급액 133,320원. 받은 수수료 − 딜러 지급액 = 회사 수익 46,681원. 1원 미만은 버립니다.',
    '베타약품의 해당 월 지급 기준을 충족하지 못해 지급액이 0원입니다.',
    '처방 금액 600,001원 × 제약사 수수료율 45% = 받은 수수료 270,000원. 처방 금액 600,001원 × 딜러 수수료율 30% = 딜러 지급액 180,000원. 받은 수수료 − 딜러 지급액 = 회사 수익 90,000원. 1원 미만은 버립니다.',
  ]);
  assert.deepEqual(await bases(as('accountant')), [
    '처방 금액 400,003원 × 제약사 수수료율 45% = 받은 수수료 180,001원. 처방 금액 400,003원 × 딜러 수수료율 33.33% = 딜러 지급액 133,320원. 1원 미만은 버립니다.',
    '베타약품의 해당 월 지급 기준을 충족하지 못해 지급액이 0원입니다.',
    '처방 금액 600,001원 × 제약사 수수료율 45% = 받은 수수료 270,000원. 처방 금액 600,001원 × 딜러 수수료율 30% = 딜러 지급액 180,000원. 1원 미만은 버립니다.',
  ]);
  assert.deepEqual(await bases(as('viewer')), ['딜러 지급액 133,320원. 1원 미만은 버립니다.', '딜러 지급액 0원. 1원 미만은 버립니다.', '딜러 지급액 180,000원. 1원 미만은 버립니다.']);
  assert.deepEqual(await bases(as('dealer', 'd-x2')), ['처방 금액 400,003원 × 딜러 수수료율 33.33% = 받을 금액 133,320원. 1원 미만은 버립니다.']);
});

test('알림은 역할이 보는 합계로만 쓴다', async () => {
  const head = '2026년 11월 정산은 확정 전으로, 금액이 변경될 수 있습니다. ';
  assert.equal(await notice(as('owner')), `${head}받은 수수료 450,001원 · 딜러 지급액 313,320원 · 회사 수익 136,681원. 지급 기준 미충족으로 지급액이 없는 정산이 1건 있습니다.`);
  assert.equal(await notice(as('accountant')), `${head}받은 수수료 450,001원 · 딜러 지급액 313,320원. 지급 기준 미충족으로 지급액이 없는 정산이 1건 있습니다.`);
  assert.equal(await notice(as('viewer')), `${head}딜러 지급액 313,320원.`);
  assert.equal(await notice(as('dealer', 'd-x2')), `${head}받을 금액 133,320원.`);
});

test('CSV 전체: 보기 전용', async () => {
  assert.equal(
    (await call(smallData(), as('viewer'), 'csv')).body,
    [
      '﻿딜러 ID,딜러,제약사,딜러 지급액,계산 근거',
      'd-x2,임꺽정,알파제약,"133,320원","딜러 지급액 133,320원. 1원 미만은 버립니다."',
      'd-x1,홍길동,베타약품,0원,딜러 지급액 0원. 1원 미만은 버립니다.',
      'd-x1,홍길동,알파제약,"180,000원","딜러 지급액 180,000원. 1원 미만은 버립니다."',
      '합계,,,"313,320원",',
      '2026-11 · 확정 전',
      '',
    ].join('\r\n'),
  );
});

test('예전 확정 사본에 나중에 생긴 칸이 없어도 나머지를 보여 준다', async () => {
  const data = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
  const old = JSON.parse(JSON.stringify(data.confirmed)) as typeof data.confirmed;
  for (const row of old[MONTH]!.rows) delete (row as Partial<SettlementRow>).hospitals;
  const res = await call({ ...data, confirmed: old }, as('owner'));
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).totals.payout, 313_320);
  assert.equal((await call({ ...data, confirmed: old }, as('owner'), 'csv')).status, 200);
});

test('계산 근거의 단계도 볼 수 있는 칸으로만 만들고, 글과 같은 금액을 말한다', async () => {
  const first = async (headers: Record<string, string | undefined>) => JSON.parse((await call(smallData(), headers)).body).rows.find((r: { payout: number }) => r.payout > 0);
  const labels = async (headers: Record<string, string | undefined>) => (await first(headers)).steps.map((s: { label: string; terms: { label: string }[] }) => [s.label, ...s.terms.map((t) => t.label)]);
  assert.deepEqual(await labels(as('owner')), [['받은 수수료', '처방 금액', '제약사 수수료율'], ['딜러 지급액', '처방 금액', '딜러 수수료율'], ['회사 수익', '받은 수수료', '딜러 지급액']]);
  assert.deepEqual(await labels(as('accountant')), [['받은 수수료', '처방 금액', '제약사 수수료율'], ['딜러 지급액', '처방 금액', '딜러 수수료율']]);
  assert.deepEqual(await labels(as('viewer')), [['딜러 지급액']]);
  assert.deepEqual(await labels(as('dealer', 'd-x2')), [['받을 금액', '처방 금액', '딜러 수수료율']]);
  for (const headers of [as('owner'), as('accountant'), as('viewer'), as('dealer', 'd-x2')]) {
    const row = await first(headers);
    for (const step of row.steps) assert.ok(row.basis.includes(`${step.label} ${step.result}`), row.basis);
  }
});
