import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { GET as DEALER } from '../src/app/api/dealers/[month]/[id]/route.ts';
import { GET as DEALERS } from '../src/app/api/dealers/[month]/route.ts';
import { projectPart } from '../src/domain/policy.ts';
import { confirmMonth } from '../src/domain/settle.ts';
import type { Dataset } from '../src/domain/types.ts';
import type { DealerDetail, DealerList } from '../src/lib/dealers-api.ts';
import { getSettlement } from '../src/server/api.ts';
import { appPool } from '../src/server/db.ts';
import { getDealer, getDealers } from '../src/server/dealers.ts';
import { loadMonth, loadRecent } from '../src/server/store.ts';
import { loginCookie, openDb } from './db.ts';
import { as, MONTH, rx, smallData } from './fixtures.ts';

/**
 * 손으로 계산한 기대값
 * 2026-11 (확정 전, fixtures 의 smallData): 홍길동 2건, 1건 미충족, 처방 1,100,001 / 받음 270,000 / 지급 180,000 / 수익 90,000
 *   임꺽정 1건, 처방 400,003 / 받음 180,001 / 지급 133,320 / 수익 46,681. 성춘향은 명단에만 있고 처방이 없다
 * 2026-10 (확정): 그때 d-x1 의 이름은 홍길순, 알파제약의 율은 20% 였다. d-x9 장길산은 지금 명단에 없다
 *   알파제약 합계 600,001 + 500,000 = 1,100,001 로 기준을 채운다
 *   홍길순 45% = 270,000 / 20% = 120,000 / 수익 150,000. 장길산 45% = 225,000 / 10% = 50,000 / 수익 175,000
 * 2026-07: 임꺽정 1건 100원, 미충족이라 0원. 2026-08·09 는 자료가 없다
 */
const OCT = '2026-10';
function october() {
  const then: Dataset = {
    ...smallData(),
    dealers: [
      { id: 'd-x1', name: '홍길순', kind: 'employee', rates: { 'p-a': 2000 } },
      { id: 'd-x9', name: '장길산', kind: 'contractor', rates: { 'p-a': 1000 } },
    ],
    prescriptions: [rx('o1', 'd-x1', 'p-a', '옛날의원', 600_001, { month: OCT }), rx('o9', 'd-x9', 'p-a', '산골약국', 500_000, { month: OCT })],
  };
  return confirmMonth(then, OCT, new Date('2026-11-05T00:00:00Z')).confirmed;
}
const company = (): Dataset => {
  const now = smallData();
  return {
    ...now,
    dealers: [...now.dealers, { id: 'd-x3', name: '성춘향', kind: 'employee', rates: { 'p-b': 2000 } }],
    prescriptions: [...now.prescriptions, rx('j1', 'd-x2', 'p-a', '바다약국', 100, { month: '2026-07' })],
    confirmed: october(),
  };
};

let db: Awaited<ReturnType<typeof openDb>>;
before(async () => {
  db = await openDb(company());
  process.env.DATABASE_URL = db.url;
});
after(async () => {
  await appPool().end();
  await db.drop();
});

const COMPANY = ['owner', 'accountant', 'viewer'] as const;
const ask = async (id: string | null, month: string, dealerId?: string) => {
  const url = `http://localhost/api/dealers/${month}${dealerId === undefined ? '' : `/${dealerId}`}`;
  const request = new Request(url, { headers: id ? { cookie: await loginCookie(id) } : {} });
  return dealerId === undefined ? DEALERS(request, { params: Promise.resolve({ month }) }) : DEALER(request, { params: Promise.resolve({ month, id: dealerId }) });
};
const list = async (id: string, month = MONTH): Promise<DealerList> => (await ask(id, month)).json();
const detail = async (id: string, dealerId: string, month = MONTH): Promise<DealerDetail> => (await ask(id, month, dealerId)).json();

const cell = (key: string, label: string) => ({ key, label });
const MEASURES = {
  owner: [cell('count', '정산 건수'), cell('missed', '지급 기준 미충족'), cell('prescriptionAmount', '처방 금액'), cell('received', '받은 수수료'), cell('payout', '딜러 지급액'), cell('companyMargin', '회사 수익')],
  accountant: [cell('count', '정산 건수'), cell('missed', '지급 기준 미충족'), cell('prescriptionAmount', '처방 금액'), cell('received', '받은 수수료'), cell('payout', '딜러 지급액')],
  viewer: [cell('count', '정산 건수'), cell('payout', '딜러 지급액')],
};

test('딜러 목록: 대표는 모두, 처방이 없는 딜러도 0으로 나온다', async () => {
  assert.deepEqual(await list('owner'), {
    month: MONTH,
    status: 'draft',
    role: 'owner',
    focus: 'companyMargin',
    columns: [cell('dealerName', '딜러'), ...MEASURES.owner],
    dealers: [
      { dealerId: 'd-x3', dealerName: '성춘향', count: 0, missed: 0, prescriptionAmount: 0, received: 0, payout: 0, companyMargin: 0 },
      { dealerId: 'd-x2', dealerName: '임꺽정', count: 1, missed: 0, prescriptionAmount: 400_003, received: 180_001, payout: 133_320, companyMargin: 46_681 },
      { dealerId: 'd-x1', dealerName: '홍길동', count: 2, missed: 1, prescriptionAmount: 1_100_001, received: 270_000, payout: 180_000, companyMargin: 90_000 },
    ],
    totals: { count: 3, missed: 1, prescriptionAmount: 1_500_004, received: 450_001, payout: 313_320, companyMargin: 136_681 },
  });
});

test('딜러 목록: 정산 담당은 회사 수익만 없고, 보기 전용은 이름과 건수와 지급액뿐이다', async () => {
  const accountant = await list('accountant');
  assert.deepEqual(accountant.columns, [cell('dealerName', '딜러'), ...MEASURES.accountant]);
  assert.deepEqual(accountant.dealers[1], { dealerId: 'd-x2', dealerName: '임꺽정', count: 1, missed: 0, prescriptionAmount: 400_003, received: 180_001, payout: 133_320 });
  assert.deepEqual(accountant.totals, { count: 3, missed: 1, prescriptionAmount: 1_500_004, received: 450_001, payout: 313_320 });

  assert.deepEqual(await list('viewer'), {
    month: MONTH,
    status: 'draft',
    role: 'viewer',
    focus: 'payout',
    columns: [cell('dealerName', '딜러'), ...MEASURES.viewer],
    dealers: [
      { dealerId: 'd-x3', dealerName: '성춘향', count: 0, payout: 0 },
      { dealerId: 'd-x2', dealerName: '임꺽정', count: 1, payout: 133_320 },
      { dealerId: 'd-x1', dealerName: '홍길동', count: 2, payout: 180_000 },
    ],
    totals: { count: 3, payout: 313_320 },
  });
});

test('딜러 상세: 요약, 정산 줄, 계약 수수료율, 거래처, 추이가 있다', async () => {
  const body = await detail('owner', 'd-x1');
  assert.deepEqual(Object.keys(body), ['month', 'status', 'role', 'focus', 'columns', 'rows', 'totals', 'total', 'dealer', 'measures', 'contracts', 'hospitals', 'trend']);
  assert.deepEqual(body.dealer, { dealerId: 'd-x1', dealerName: '홍길동', count: 2, missed: 1, prescriptionAmount: 1_100_001, received: 270_000, payout: 180_000, companyMargin: 90_000 });
  assert.deepEqual(body.measures, MEASURES.owner);
  // 처방이 있는 제약사만이 아니라 계약한 제약사가 모두 나온다. 미확인 처방의 유령의원은 없다
  assert.deepEqual(body.contracts, [
    { pharmaName: '베타약품', receivedRateBp: 4000, dealerRateBp: 2500 },
    { pharmaName: '알파제약', receivedRateBp: 4500, dealerRateBp: 3000 },
  ]);
  assert.deepEqual(body.hospitals, ['하늘의원']);
  assert.deepEqual(body.trend, {
    months: [
      { month: '2026-07', status: 'draft', count: 0, missed: 0, prescriptionAmount: 0, received: 0, payout: 0, companyMargin: 0 },
      { month: OCT, status: 'confirmed', count: 1, missed: 0, prescriptionAmount: 600_001, received: 270_000, payout: 120_000, companyMargin: 150_000 },
      { month: MONTH, status: 'draft', count: 2, missed: 1, prescriptionAmount: 1_100_001, received: 270_000, payout: 180_000, companyMargin: 90_000 },
    ],
    totals: { count: 3, missed: 1, prescriptionAmount: 1_700_002, received: 540_000, payout: 300_000, companyMargin: 240_000 },
  });
});

test('딜러 상세: 역할마다 못 보는 칸은 이름도 없다', async () => {
  const accountant = await detail('accountant', 'd-x1');
  assert.deepEqual([accountant.contracts?.length, accountant.hospitals], [2, ['하늘의원']]);
  assert.deepEqual(accountant.trend.totals, { count: 3, missed: 1, prescriptionAmount: 1_700_002, received: 540_000, payout: 300_000 });

  const viewer = await detail('viewer', 'd-x1');
  assert.deepEqual(Object.keys(viewer), ['month', 'status', 'role', 'focus', 'columns', 'rows', 'totals', 'total', 'dealer', 'measures', 'trend']);
  assert.deepEqual(viewer.dealer, { dealerId: 'd-x1', dealerName: '홍길동', count: 2, payout: 180_000 });
  assert.deepEqual(viewer.trend, {
    months: [
      { month: '2026-07', status: 'draft', count: 0, payout: 0 },
      { month: OCT, status: 'confirmed', count: 1, payout: 120_000 },
      { month: MONTH, status: 'draft', count: 2, payout: 180_000 },
    ],
    totals: { count: 3, payout: 300_000 },
  });

  const hidden = {
    owner: ['kind', 'employee', 'contractor', '유령의원', '999999', 'version', 'unverifiedCount'],
    accountant: ['kind', 'employee', '유령의원', 'companyMargin', '회사 수익', '90000', '90,000', '136681', '46681', '150000}', '240000}'],
    viewer: ['kind', 'employee', '의원', '약국', 'hospitals', 'missed', '지급 기준', 'thresholdMet', 'RateBp', '수수료율', 'contracts', 'received', '받은 수수료', '270000', '270,000', 'prescriptionAmount', '처방 금액', '1100001', '600001', 'companyMargin', '회사 수익', '90000'],
  };
  for (const role of COMPANY)
    for (const month of [MONTH, OCT])
      for (const dealerId of [undefined, 'd-x1']) {
        const res = await ask(role, month, dealerId);
        assert.equal(res.status, 200);
        const all = JSON.stringify([...res.headers]) + (await res.text());
        for (const secret of hidden[role]) assert.ok(!all.includes(secret), `${role} ${month} ${dealerId}: ${secret}`);
      }
});

test('딜러 상세: 다른 딜러의 이름과 거래처가 섞이지 않는다', async () => {
  for (const role of COMPANY) {
    const text = JSON.stringify(await detail(role, 'd-x1'));
    for (const other of ['임꺽정', '바다약국', '성춘향', '장길산', '산골약국', 'd-x2', '133320']) assert.ok(!text.includes(other), `${role}: ${other}`);
  }
});

test('딜러 API: 정산 줄과 합계가 정산 API 와 1원도 다르지 않다', async () => {
  for (const role of COMPANY)
    for (const month of ['2026-07', OCT, MONTH, '2026-12']) {
      const settlement = async (dealer?: string) => JSON.parse((await getSettlement({ month, dealer, headers: as(role) }, loadMonth)).body);
      const [body, whole] = [await list(role, month), await settlement()];
      const { count, missed, ...money } = body.totals;
      assert.deepEqual(money, whole.totals, `${role} ${month}`);
      assert.equal(count, whole.rows.length);
      assert.equal(missed, role === 'viewer' ? undefined : whole.rows.filter((r: { thresholdMet: boolean }) => !r.thresholdMet).length);
      for (const key of Object.keys(body.totals)) assert.equal(body.dealers.reduce((sum, d) => sum + Number(d[key as 'count']), 0), body.totals[key as 'count'], key);

      for (const dealer of body.dealers) {
        const [one, same] = [await detail(role, dealer.dealerId, month), await settlement(dealer.dealerId)];
        assert.deepEqual([one.columns, one.rows, one.totals, one.total, one.hospitals], [same.columns, same.rows, same.totals, same.total, same.options.hospitals && one.rows.length ? [...new Set(same.rows.flatMap((r: { hospitals: string[] }) => r.hospitals))] : same.options.hospitals && []]);
        assert.deepEqual(one.dealer, dealer);
        const last = one.trend.months.at(-1)!;
        if (month !== '2026-12') assert.deepEqual({ dealerId: dealer.dealerId, dealerName: dealer.dealerName, ...last }, { ...dealer, month, status: body.status });
      }
    }
});

test('확정한 달: 사본의 이름과 율을 쓰고, 명단에서 빠진 딜러도 나온다', async () => {
  const body = await list('owner', OCT);
  assert.deepEqual([body.status, body.confirmedAt], ['confirmed', '2026-11-05T00:00:00.000Z']);
  assert.deepEqual(body.dealers.map((d) => [d.dealerId, d.dealerName, d.payout]), [['d-x3', '성춘향', 0], ['d-x2', '임꺽정', 0], ['d-x9', '장길산', 50_000], ['d-x1', '홍길순', 120_000]]);
  assert.deepEqual(body.totals, { count: 2, missed: 0, prescriptionAmount: 1_100_001, received: 495_000, payout: 170_000, companyMargin: 325_000 });

  const one = await detail('owner', 'd-x1', OCT);
  assert.equal(one.dealer.dealerName, '홍길순');
  // 지금 율(30%)이 아니라 확정할 때의 율이다. 그때 처방이 없던 제약사의 율은 남아 있지 않다
  assert.deepEqual(one.contracts, [{ pharmaName: '알파제약', receivedRateBp: 4500, dealerRateBp: 2000 }]);
  // 확정한 달을 보면 그 달까지만 나온다
  assert.deepEqual(one.trend.months.map((m) => m.month), ['2026-07', OCT]);
  assert.deepEqual((await detail('owner', 'd-x9', OCT)).trend.months.map((m) => [m.month, m.payout]), [['2026-07', 0], [OCT, 50_000]]);
});

test('처방이 없는 딜러의 상세: 0원과 빈 줄이고, 계약 수수료율은 나온다', async () => {
  const body = await detail('owner', 'd-x3');
  assert.deepEqual([body.rows, body.hospitals, body.contracts], [[], [], [{ pharmaName: '베타약품', receivedRateBp: 4000, dealerRateBp: 2000 }]]);
  assert.deepEqual(body.totals, { prescriptionAmount: 0, received: 0, payout: 0, companyMargin: 0 });
  assert.deepEqual(body.trend.months.map((m) => [m.month, m.count, m.payout]), [['2026-07', 0, 0], [OCT, 0, 0], [MONTH, 0, 0]]);
  // 확정한 달의 사본에는 이 딜러의 율이 없다
  assert.deepEqual((await detail('owner', 'd-x3', OCT)).contracts, []);
});

test('자료가 없는 달: 명단이 0원으로 나오고, 추이에는 있는 달만 싣는다', async () => {
  const body = await list('owner', '2026-12');
  assert.deepEqual([body.status, body.dealers.map((d) => d.count), body.totals.payout], ['draft', [0, 0, 0], 0]);
  assert.deepEqual((await detail('viewer', 'd-x2', '2026-12')).trend.months.map((m) => m.month), ['2026-07', OCT, MONTH]);
  assert.deepEqual((await detail('viewer', 'd-x2', '2020-01')).trend, { months: [], totals: { count: 0, payout: 0 } });
});

test('딜러 API: 로그인하지 않으면 401, 딜러와 처방 담당은 무엇을 물어도 같은 403 이다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const answers = new Set<string>();
  for (const [month, dealerId] of [[MONTH, undefined], ['2026-13', undefined], [MONTH, 'd-x1'], [MONTH, 'd-nope'], ['2026-13', 'd-x1']] as const) {
    assert.equal((await ask(null, month, dealerId)).status, 401);
    for (const id of ['dealer1', 'dealer2', 'prescriber']) {
      const res = await ask(id, month, dealerId);
      answers.add(JSON.stringify([res.status, [...res.headers], await res.text()]));
    }
  }
  assert.equal(answers.size, 1);
  const [status, , text] = JSON.parse([...answers][0]!);
  assert.deepEqual([status, JSON.parse(text).error.code], [403, 'forbidden']);
});

test('딜러 API: 틀린 달은 400, 없는 딜러는 정해진 문장이다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const code = async (month: string, dealerId?: string) => {
    const res = await ask('viewer', month, dealerId);
    const { error } = await res.json();
    assert.deepEqual(Object.keys(error), ['code', 'message']);
    return [res.status, error.code];
  };
  for (const month of ['2026-13', '2026-1', '', '__proto__', '2026-11\u0000']) {
    assert.deepEqual(await code(month), [400, 'month_invalid'], month);
    // 달과 딜러가 다 틀리면 달을 먼저 말한다
    assert.deepEqual(await code(month, 'd-nope'), [400, 'month_invalid'], month);
  }
  for (const id of ['d-nope', '__proto__', '홍길동', 'd-x1 ', '\u0000']) assert.deepEqual(await code(MONTH, id), [403, 'dealer_unknown'], id);
  // 확정한 달의 사본에만 있는 딜러는 그 달에만 있다
  assert.deepEqual(await code(MONTH, 'd-x9'), [403, 'dealer_unknown']);
  assert.equal((await ask('viewer', OCT, 'd-x9')).status, 200);
});

test('누구의 값인지 알리고, 저장하지 못하게 한다', async () => {
  for (const role of COMPANY)
    for (const dealerId of [undefined, 'd-x1']) {
      const { headers } = await ask(role, MONTH, dealerId);
      assert.deepEqual([headers.get('x-viewer'), headers.get('cache-control')], [role, 'no-store']);
    }
});

const run = async (role: string, dealerId: string, months: string[], data: (month: string) => Dataset): Promise<DealerDetail> =>
  JSON.parse((await getDealer({ month: months.at(-1)!, dealerId, headers: as(role) }, async () => ({ data: data(months.at(-1)!), recent: months.map((month) => ({ month, data: data(month) })) }))).body);

test('추이: 최소 금액이 없던 달에는 제외 금액이 없고, 합계는 있는 달만 더한다', async () => {
  // 11월부터 알파제약의 최소 금액이 500,000 이라 바다약국 400,003 이 빠진다
  const data = (month: string): Dataset => ({ ...smallData(), prescriptions: smallData().prescriptions.map((p) => ({ ...p, month })), minimums: month < MONTH ? [] : [{ pharmaId: 'p-a', from: MONTH, amount: 500_000 }] });
  const { trend, measures } = await run('owner', 'd-x2', [OCT, MONTH], data);
  assert.deepEqual(trend.months.map((m) => [m.prescriptionAmount, m.excludedAmount]), [[400_003, undefined], [0, 400_003]]);
  assert.ok(!('excludedAmount' in trend.months[0]!));
  assert.deepEqual([trend.totals.prescriptionAmount, trend.totals.excludedAmount], [400_003, 400_003]);
  assert.ok(measures.some((m) => m.key === 'excludedAmount'));

  const viewer = JSON.stringify(await run('viewer', 'd-x2', [OCT, MONTH], data));
  for (const secret of ['excluded', '제외', '400003', '400,003', 'minimum']) assert.ok(!viewer.includes(secret), secret);
});

test('딜러 API: 계산이나 명단에 표에 없는 칸이 늘어도 어느 역할에게도 나가지 않는다', async () => {
  const secret = { secretMargin: 77_777 };
  const data = (month: string): Dataset => {
    const now = smallData();
    const base = { ...now, dealers: now.dealers.map((d) => ({ ...d, ...secret })), pharmas: now.pharmas.map((p) => ({ ...p, ...secret })), prescriptions: now.prescriptions.map((p) => ({ ...p, month })) };
    const { confirmed } = confirmMonth(base, month, new Date('2026-12-01T00:00:00Z'));
    return { ...base, confirmed: { [month]: { ...confirmed[month]!, rows: confirmed[month]!.rows.map((r) => ({ ...r, ...secret })) } } };
  };
  for (const role of COMPANY) {
    const one = await run(role, 'd-x1', [OCT, MONTH], data);
    const all = JSON.parse((await getDealers({ month: MONTH, headers: as(role) }, async () => data(MONTH))).body);
    assert.deepEqual([one.trend.months.length, all.dealers.length], [2, 2]);
    for (const word of ['secretMargin', '77777', '77,777']) assert.ok(!JSON.stringify([one, all]).includes(word), role);
  }
});

test('정산 줄 밖에서 온 이름과 율도 같은 공개 표로 가린다', () => {
  const part = { dealerId: 'd-x1', dealerName: '홍길동', pharmaName: '알파제약', receivedRateBp: 4500, dealerRateBp: 3000 };
  assert.deepEqual(projectPart(part, 'owner'), part);
  assert.deepEqual(projectPart(part, 'accountant'), part);
  assert.deepEqual(projectPart(part, 'viewer'), { dealerId: 'd-x1', dealerName: '홍길동', pharmaName: '알파제약' });
  assert.deepEqual(projectPart(part, 'dealer'), { dealerId: 'd-x1', dealerName: '홍길동', pharmaName: '알파제약', dealerRateBp: 3000 });
  assert.deepEqual(projectPart({ dealerName: '홍길동', kind: 'employee' } as object, 'owner'), { dealerName: '홍길동' });
});

test('추이의 자료: 그 달까지 자료가 있는 최근 여섯 달을 연결 하나, 한 시점에서 읽는다', async (t) => {
  const months = ['2026-01', '2026-02', '2026-04', '2026-05', '2026-06', '2026-08', '2026-09', '2026-10'];
  const eight = await openDb({ ...smallData(), prescriptions: months.map((month) => rx(`m${month}`, 'd-x1', 'p-a', '하늘의원', 1_000_001, { month })) });
  t.after(eight.drop);
  const connect = t.mock.method(eight.pool, 'connect');
  const at = async (month: string) => (await loadRecent(month, 6, eight.pool)).recent.map((r) => r.month);
  assert.deepEqual(await at('2026-10'), ['2026-04', '2026-05', '2026-06', '2026-08', '2026-09', '2026-10']);
  assert.equal(connect.mock.callCount(), 1);
  assert.deepEqual(await at('2026-07'), ['2026-01', '2026-02', '2026-04', '2026-05', '2026-06']);
  assert.deepEqual(await at('2025-12'), []);

  // 달마다 그 달의 처방만 있고, 정산 API 가 읽은 것과 같은 자료를 쓴다
  const { data, recent } = await loadRecent('2026-10', 6, eight.pool);
  for (const r of recent) assert.deepEqual(r.data.prescriptions.map((p) => p.month), [r.month]);
  assert.equal(data, recent.at(-1)!.data);
  assert.equal(data, await loadMonth('2026-10', eight.pool));

  // 자료가 바뀌면 다음부터 새 값이다
  await eight.pool.query("UPDATE prescriptions SET amount = 5 WHERE month = '2026-04'");
  assert.equal((await loadRecent('2026-10', 6, eight.pool)).recent[0]!.data.prescriptions[0]!.amount, 5);
});
