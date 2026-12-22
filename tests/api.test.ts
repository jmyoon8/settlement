import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ERRORS, type ErrorCode } from '../src/domain/errors.ts';
import type { Dataset } from '../src/domain/types.ts';
import { confirmMonth } from '../src/domain/settle.ts';
import { getSettlement } from '../src/server/api.ts';
import { readSeed } from '../src/server/setup.ts';
import { project } from '../src/domain/policy.ts';
import { toCsv } from '../src/views/csv.ts';
import { as, call, MONTH, rx, smallData } from './fixtures.ts';

const broken = (change: (data: Dataset) => void) => {
  const data = smallData();
  change(data);
  return data;
};

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

// 자료 오류(500)는 원인이 무엇이든 응답 코드와 문장이 하나다. cause 는 서버 로그에만 남는 자세한 코드
const CASES: [name: string, code: ErrorCode, status: number, run: (log?: (line: string) => void) => ReturnType<typeof call>, cause?: ErrorCode][] = [
  ['역할이 없음', 'role_required', 400, (log) => call(smallData(), {}, undefined, MONTH, log)],
  ['모르는 역할', 'role_unknown', 400, (log) => call(smallData(), as('홍길동'), undefined, MONTH, log)],
  ['대문자 역할', 'role_unknown', 400, (log) => call(smallData(), as('OWNER'), undefined, MONTH, log)],
  ['딜러 ID 없음', 'dealer_id_required', 400, (log) => call(smallData(), as('dealer', '  '), undefined, MONTH, log)],
  ['모르는 딜러 ID', 'dealer_unknown', 403, (log) => call(smallData(), as('dealer', 'd-x9'), undefined, MONTH, log)],
  ['딜러 ID 둘을 이어 보냄', 'dealer_unknown', 403, (log) => call(smallData(), as('dealer', 'd-x1, d-x2'), undefined, MONTH, log)],
  ['잘못된 달', 'month_invalid', 400, (log) => call(smallData(), as('owner'), undefined, '2026-13', log)],
  ['잘못된 형식', 'format_invalid', 400, (log) => call(smallData(), as('owner'), 'xlsx', MONTH, log)],
  ['빈 형식', 'format_invalid', 400, (log) => call(smallData(), as('owner'), '', MONTH, log)],
  ['딜러 율 빠짐', 'data_invalid', 500, (log) => call(broken((d) => (d.dealers[1]!.rates = {})), as('dealer', 'd-x1'), undefined, MONTH, log), 'dealer_rate_missing'],
  ['딜러 율이 더 큼', 'data_invalid', 500, (log) => call(broken((d) => (d.dealers[1]!.rates = { 'p-a': 9999 })), as('dealer', 'd-x1'), undefined, MONTH, log), 'rate_inverted'],
  ['금액 범위 밖', 'data_invalid', 500, (log) => call(broken((d) => (d.prescriptions[1]!.amount = -400_003)), as('viewer'), 'csv', MONTH, log), 'amount_out_of_range'],
  ['모르는 제약사', 'data_invalid', 500, (log) => call(broken((d) => d.prescriptions.push(rx('r9', 'd-x2', 'p-z', '바다약국', 1))), as('dealer', 'd-x1'), undefined, MONTH, log)],
  ['확정 사본이 깨짐', 'data_invalid', 500, (log) => call(broken((d) => (d.confirmed[MONTH] = { 임꺽정: 400_003 } as never)), as('viewer'), undefined, MONTH, log)],
];

for (const [name, code, status, run, cause = code] of CASES)
  test(`오류: ${name} → ${code}, 정해진 문장만 나간다`, async () => {
    const logs: string[] = [];
    const res = await run((line) => logs.push(line));
    assert.equal(res.status, status);
    assert.deepEqual(res.headers, JSON_HEADERS);
    assert.deepEqual(JSON.parse(res.body), { error: { code, message: ERRORS[code].message } });
    assert.equal(logs.length, 1);
    assert.ok(logs[0]!.startsWith(`[settlement] ${cause}`), logs[0]);
  });

test('오류: 자료 파일을 못 읽어도 정해진 문장만 나가고 경로는 로그에만 남는다', async () => {
  const logs: string[] = [];
  const res = await getSettlement({ month: MONTH, headers: as('owner') }, () => readSeed('없는폴더/홍길동.json'), (line) => logs.push(line));
  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(res.body), { error: { code: 'data_invalid', message: ERRORS.data_invalid.message } });
  assert.match(logs.join(), /홍길동/);
});

test('오류: 자료 오류의 공통 문장은 원인을 말하지 않는다', () => {
  assert.equal(ERRORS.data_invalid.message, '정산 자료에 오류가 있어 정산을 생성하지 못했습니다. 정산 담당자에게 문의해 주십시오.');
});

test('명단에서 빠진 딜러: 확정된 달은 자기 줄만 보고, 확정되지 않은 달과 남의 ID 는 막힌다', async () => {
  const data = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
  data.dealers = data.dealers.filter((d) => d.id !== 'd-x2');
  const { status, body } = await call(data, as('dealer', 'd-x2'));
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(body).rows.map((r: { dealerId: string; payout: number }) => [r.dealerId, r.payout]), [['d-x2', 133_320]]);
  for (const secret of ['홍길동', 'd-x1', '하늘의원']) assert.ok(!body.includes(secret), secret);

  const codeOf = async (id: string, month: string) => JSON.parse((await call(data, as('dealer', id), undefined, month)).body).error?.code;
  assert.equal(await codeOf('d-x2', '2026-12'), 'dealer_unknown');
  assert.equal(await codeOf('d-x9', MONTH), 'dealer_unknown');
  assert.equal(await codeOf('d-x1', MONTH), undefined); // 명단에 있는 딜러는 그대로 본다
});

for (const bad of [undefined, null, '133320', 1.5])
  test(`확정 사본의 줄 돈이 ${JSON.stringify(bad)} 이면 합계를 줄이지 않고 멈춘다`, async () => {
    const data = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
    const old = structuredClone(data.confirmed);
    Object.assign(old[MONTH]!.rows[0]!, { payout: bad });
    for (const format of ['json', 'csv']) {
      const res = await call({ ...data, confirmed: old }, as('viewer'), format);
      assert.deepEqual([res.status, JSON.parse(res.body).error.code], [500, 'data_invalid']);
    }
  });

test('모든 오류 문장에 금액·율·이름·ID 가 없다', () => {
  for (const [code, { message }] of Object.entries(ERRORS)) {
    // 숫자는 달을 적는 법을 알려 주는 예시(2026-11)만 쓴다
    assert.doesNotMatch(message.replace('2026-11', ''), /\d|%/, code);
    for (const secret of ['홍길동', '임꺽정', '알파제약', '하늘의원', 'd-x', 'p-a']) assert.ok(!message.includes(secret), code);
  }
});

test('딜러가 아닌 역할은 딜러 ID 를 보내도 무시한다', async () => {
  assert.equal((await call(smallData(), as('viewer', 'd-x1'))).body, (await call(smallData(), as('viewer'))).body);
});

test('처방이 없는 달은 빈 목록으로 답한다', async () => {
  const body = JSON.parse((await call(smallData(), as('dealer', 'd-x1'), undefined, '2026-09')).body);
  assert.deepEqual([body.rows, body.totals, body.notification], [
    [],
    { prescriptionAmount: 0, payout: 0 },
    '2026년 9월에는 정산할 처방이 없습니다.',
  ]);
});

const csvName = (dealerName: string) => {
  const row = { dealerId: 'd-x1', dealerName, pharmaName: '알파제약', payout: 1 } as never;
  return toCsv(project({ month: MONTH, status: 'draft', rows: [row] }, { role: 'viewer' })).split('d-x1,')[1]!.split(',알파제약')[0];
};

test('CSV: 수식으로 읽힐 칸은 앞에 작은따옴표를 붙인다', () => {
  assert.equal(csvName('=1+1'), "'=1+1");
  assert.equal(csvName('+82'), "'+82");
  assert.equal(csvName('-1'), "'-1");
  assert.equal(csvName('@SUM'), "'@SUM");
  assert.equal(csvName('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvName('\t=1'), "'\t=1");
  assert.equal(csvName('\r=1'), `"'\r=1"`);
  assert.equal(csvName('\n=1'), `"'\n=1"`);
  assert.equal(csvName('홍=길동'), '홍=길동');
});

test('CSV: 쉼표·따옴표·줄바꿈이 있는 칸은 감싼다', () => {
  assert.equal(csvName('홍,길"동\n2'), '"홍,길""동\n2"');
});
