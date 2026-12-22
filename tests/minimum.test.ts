import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import type { ErrorCode } from '../src/domain/errors.ts';
import { confirmMonth, settleMonth } from '../src/domain/settle.ts';
import type { Dataset, Prescription } from '../src/domain/types.ts';
import { getDashboard } from '../src/server/api.ts';
import { getPrescriptions } from '../src/server/prescriptions.ts';
import { confirm, loadMonth, monthVersion, setMinimum } from '../src/server/store.ts';
import { openDb } from './db.ts';
import { accountOf, as, call, MONTH, rx, smallData } from './fixtures.ts';

/**
 * 알파제약: 받는 율 45%, 지급 기준 1,000,000원, 11월부터 최소 정산 금액 100,000원.
 *   하늘의원 950,000(홍길동) · 바다약국 100,000(임꺽정, 최소 금액과 같음) · 작은약국 60,000(홍길동) + small(임꺽정)
 * small 이 39,999 면 작은약국은 99,999 로 1원 모자라 둘 다 제외된다. 남은 합계 1,050,000 은 지급 기준을 넘는다.
 *   홍길동 950,000: 45% = 427,500 / 30% = 285,000 / 회사 수익 142,500
 *   임꺽정 100,000: 45% = 45,000 / 33.33% = 33,330 / 회사 수익 11,670
 */
const data = (small = 39_999, over: Partial<Dataset> = {}): Dataset => ({
  ...smallData(),
  prescriptions: [
    rx('r1', 'd-x1', 'p-a', '하늘의원', 950_000),
    rx('r2', 'd-x2', 'p-a', '바다약국', 100_000),
    rx('r3', 'd-x1', 'p-a', '작은약국', 60_000),
    rx('r4', 'd-x2', 'p-a', '작은약국', small),
    rx('r5', 'd-x2', 'p-a', '작은약국', 500_000, { verified: false }),
  ],
  minimums: [{ pharmaId: 'p-a', from: MONTH, amount: 100_000 }],
  ...over,
});
/** 줄마다 [딜러, 처방 금액, 제외 금액, 받은 수수료, 지급액, 회사 수익] */
const brief = (d: Dataset, month = MONTH) => settleMonth(d, month).rows.map((r) => [r.dealerId, r.prescriptionAmount, r.excludedAmount, r.received, r.payout, r.companyMargin]);

test('최소 정산 금액: 두 딜러에 걸친 거래처는 합쳐서 본다. 1원 모자라면 둘 다 빼고, 같으면 둘 다 정산한다', () => {
  assert.deepEqual(brief(data()), [
    ['d-x2', 100_000, 39_999, 45_000, 33_330, 11_670],
    ['d-x1', 950_000, 60_000, 427_500, 285_000, 142_500],
  ]);
  // 60,000 + 40,000 = 100,000. 임꺽정 140,000: 63,000 / 46,662 / 16,338. 홍길동 1,010,000: 454,500 / 303,000 / 151,500
  assert.deepEqual(brief(data(40_000)), [
    ['d-x2', 140_000, 0, 63_000, 46_662, 16_338],
    ['d-x1', 1_010_000, 0, 454_500, 303_000, 151_500],
  ]);
  const [, hong] = settleMonth(data(), MONTH).rows;
  assert.deepEqual([hong!.hospitals, hong!.excludedHospitals, hong!.minimumAmount], [['작은약국', '하늘의원'], ['작은약국'], 100_000]);
});

test('최소 정산 금액: 제외한 처방은 회사 전체의 지급 기준에도 들지 않는다. 모두 제외된 줄도 0원으로 남는다', () => {
  // 바다약국이 없으면 950,000 + 99,999 = 1,049,999 로 기준을 넘지만, 제외하면 950,000 이라 못 넘는다
  const without = { ...data(), prescriptions: data().prescriptions.filter((p) => p.id !== 'r2') };
  assert.deepEqual(brief(without), [['d-x2', 0, 39_999, 0, 0, 0], ['d-x1', 950_000, 60_000, 0, 0, 0]]);
  assert.ok(settleMonth(without, MONTH).rows.every((r) => !r.thresholdMet));
  assert.ok(settleMonth({ ...without, minimums: [] }, MONTH).rows.every((r) => r.thresholdMet));
  // 기준을 넘은 제약사의 모두 제외된 줄
  const all = { ...data(), prescriptions: [...without.prescriptions, rx('r6', 'd-x1', 'p-a', '하늘의원', 50_001)] };
  assert.deepEqual(brief(all)[0], ['d-x2', 0, 39_999, 0, 0, 0]);
  assert.equal(settleMonth(all, MONTH).rows[0]!.thresholdMet, true);
});

test('최소 정산 금액: 그 달까지 시작한 것 가운데 가장 늦은 것을 쓰고, 0원이면 없는 것이다', () => {
  const minimums = [{ pharmaId: 'p-a', from: '2026-12', amount: 1 }, { pharmaId: 'p-a', from: '2026-09', amount: 100_000 }, { pharmaId: 'p-a', from: '2026-11', amount: 0 }, { pharmaId: 'p-a', from: '2026-10', amount: 2_000_000 }, { pharmaId: 'p-b', from: '2099-01', amount: 9 }];
  const at = (month: string, rules = minimums) => brief({ ...data(), minimums: rules, prescriptions: data().prescriptions.map((p) => ({ ...p, month })) }, month).map((r) => r[2]);
  assert.deepEqual([at('2026-08'), at('2026-09'), at('2026-10'), at('2026-11'), at('2026-12')], [[undefined, undefined], [39_999, 60_000], [139_999, 1_010_000], [undefined, undefined], [0, 0]]);
  assert.deepEqual(at('2026-10', minimums.toReversed()), [139_999, 1_010_000]);
  // 다른 제약사의 처방은 그대로다. 하늘의원이 베타약품에 1원이어도 뺄 것이 없다
  const other = settleMonth(data(39_999, { prescriptions: [...data().prescriptions, rx('r7', 'd-x1', 'p-b', '하늘의원', 1)] }), MONTH).rows[1]!;
  assert.deepEqual([other.pharmaName, other.prescriptionAmount, other.excludedAmount, 'minimumAmount' in other], ['베타약품', 1, 0, false]);
});

test('최소 정산 금액: 거래처 이름의 앞뒤 빈칸과 풀어 쓴 한글은 같은 거래처로 더한다. 틀린 규칙이면 멈춘다', () => {
  const split = data(39_999, { prescriptions: [rx('r1', 'd-x1', 'p-a', '작은약국', 50_000), rx('r2', 'd-x2', 'p-a', ` ${'작은약국'.normalize('NFD')}`, 50_000)] });
  assert.deepEqual(brief(split).map((r) => r[2]), [0, 0]);
  const rule = { pharmaId: 'p-a', from: MONTH, amount: 1 };
  for (const minimums of [[{ ...rule, amount: -1 }], [{ ...rule, amount: 0.5 }], [{ ...rule, amount: 100_000_000_001 }], [{ ...rule, from: 'x' }], [rule, rule]]) assert.throws(() => settleMonth({ ...data(), minimums }, MONTH), { code: 'data_invalid' }, JSON.stringify(minimums));
});

const ROLES = [as('owner'), as('accountant'), as('viewer'), as('dealer', 'd-x1'), as('dealer', 'd-x2')];

test('최소 금액이 없는 달: 어느 역할의 정산, 엑셀, 대시보드도 규칙이 생기기 전과 한 글자도 다르지 않다', async () => {
  const later = [{ pharmaId: 'p-a', from: '2026-12', amount: 100_000 }, { pharmaId: 'p-b', from: MONTH, amount: 0 }];
  const before = { ...smallData(), prescriptions: data().prescriptions };
  for (const headers of ROLES)
    for (const ask of [(d: Dataset) => call(d, headers), (d: Dataset) => call(d, headers, 'csv'), (d: Dataset) => getDashboard({ month: MONTH, headers }, () => d)]) {
      const plain = async (d: Dataset) => JSON.stringify(await ask(d)).replace(/version[^,}]+/, '');
      assert.equal(await plain({ ...before, minimums: later }), await plain(before));
      assert.doesNotMatch(await plain(before), /xcluded|inimum|최소|제외/);
    }
});

test('공개 범위: 제외 금액은 처방 금액을 보는 역할만 본다. 딜러는 자기 줄의 것만 본다', async () => {
  const seen = { '대표': [as('owner'), 99_999], '정산 담당': [as('accountant'), 99_999], '홍길동': [as('dealer', 'd-x1'), 60_000], '임꺽정': [as('dealer', 'd-x2'), 39_999] } as const;
  for (const [who, [headers, total]] of Object.entries(seen)) {
    const body = JSON.parse((await call(data(), headers)).body);
    const keys = body.columns.map((c: { key: string }) => c.key);
    assert.equal(keys[keys.indexOf('prescriptionAmount') + 1], 'excludedAmount', who);
    assert.ok(!keys.includes('minimumAmount') && !keys.includes('excludedHospitals'), who);
    assert.equal(body.totals.excludedAmount, total, who);
    assert.ok(body.total.steps.some((s: { label: string; result: string }) => s.label === '제외 금액' && s.result === `${total.toLocaleString('ko-KR')}원`), who);
    const csv = (await call(data(), headers, 'csv')).body;
    assert.match(csv.split('\r\n')[0]!, /처방 금액,제외 금액,/);
  }
  const viewer = await Promise.all([call(data(), as('viewer')), call(data(), as('viewer'), 'csv'), getDashboard({ month: MONTH, headers: as('viewer') }, () => data())]);
  assert.ok(viewer[0].body.includes('285000'));
  for (const res of viewer) assert.doesNotMatch(JSON.stringify(res), /xcluded|inimum|최소|제외|작은약국|100,000|100000|60,000|60000/);
  // 남의 제외 금액과 거래처 전체의 합계(99,999)는 딜러의 답 어디에도 없다
  for (const [headers, others] of [[as('dealer', 'd-x1'), ['39999', '39,999', '99999', '99,999', '임꺽정']], [as('dealer', 'd-x2'), ['60000', '60,000', '99999', '99,999', '홍길동']]] as const)
    for (const res of [await call(data(), headers), await call(data(), headers, 'csv'), await getDashboard({ month: MONTH, headers }, () => data())]) for (const secret of others) assert.ok(!res.body.includes(secret), secret);
});

test('계산 근거: 제외한 거래처 수와 금액을 첫 단계로 말하고, 기준을 못 채운 줄은 글로만 말한다', async () => {
  const rows = async (d: Dataset, headers = as('dealer', 'd-x1')) => JSON.parse((await call(d, headers)).body).rows;
  const [row] = await rows(data());
  assert.equal(row.basis, '최소 정산 금액 100,000원 미만인 거래처 1곳, 제외 금액 60,000원. 처방 금액 950,000원 × 딜러 수수료율 30% = 받을 금액 285,000원. 1원 미만은 버립니다.');
  assert.deepEqual(row.steps[0], { label: '제외 금액', result: '60,000원', op: '−', terms: [{ label: '최소 정산 금액 100,000원 미만인 거래처', text: '1곳' }] });
  assert.equal(row.steps.length, 2);
  const [missed] = await rows({ ...data(), prescriptions: data().prescriptions.filter((p) => p.id !== 'r2') });
  assert.deepEqual([missed.basis, missed.steps], ['최소 정산 금액 100,000원 미만인 거래처 1곳, 제외 금액 60,000원. 알파제약의 해당 월 지급 기준을 충족하지 못해 지급액이 0원입니다.', []]);
  // 제외한 것이 없는 줄은 전과 같다
  const [none] = await rows(data(40_000));
  assert.equal(none.basis, '처방 금액 1,010,000원 × 딜러 수수료율 30% = 받을 금액 303,000원. 1원 미만은 버립니다.');
});

/** 계산 코드를 쓰지 않는 다시 계산. 규칙을 글에 적힌 대로 하나씩 훑는다 */
function slow(d: Dataset, month: string) {
  const counted = d.prescriptions.filter((p) => p.month === month && p.verified);
  const minimum = (pharmaId: string) => (d.minimums ?? []).filter((m) => m.pharmaId === pharmaId && m.from <= month).sort((a, b) => b.from.localeCompare(a.from))[0]?.amount ?? 0;
  const sum = (list: Prescription[]) => list.reduce((n, p) => n + BigInt(p.amount), 0n);
  const settled = (p: Prescription) => sum(counted.filter((x) => x.pharmaId === p.pharmaId && x.hospital === p.hospital)) >= BigInt(minimum(p.pharmaId));
  const rows: Record<string, unknown[]> = {};
  for (const dealer of d.dealers)
    for (const pharma of d.pharmas) {
      const line = counted.filter((p) => p.dealerId === dealer.id && p.pharmaId === pharma.id);
      if (!line.length) continue;
      const amount = sum(line.filter(settled));
      const met = sum(counted.filter((p) => p.pharmaId === pharma.id && settled(p))) > BigInt(pharma.monthlyThreshold);
      const rate = (bp: number) => (met ? (amount * BigInt(bp)) / 10_000n : 0n);
      const [received, payout] = [rate(pharma.receivedRateBp), rate(dealer.rates[pharma.id]!)];
      const anyMinimum = d.pharmas.some((p) => minimum(p.id) > 0);
      rows[`${dealer.id}/${pharma.name}`] = [met, ...[amount, anyMinimum ? sum(line.filter((p) => !settled(p))) : undefined, received, payout, received - payout].map((n) => (n === undefined ? n : Number(n)))];
    }
  return rows;
}

test('무작위 자료 2,000벌: 단순하게 다시 계산한 것과 모든 줄이 1원까지 같다', () => {
  // 시드를 정해 둔 난수. 실패하면 같은 자료로 다시 볼 수 있다
  let seed = 20_261_222;
  const roll = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
  let excluded = 0;
  for (let round = 0; round < 2_000; round++) {
    const pharmas = Array.from({ length: 1 + roll(3) }, (_, i) => ({ id: `p-${i}`, name: `제약 ${i}`, receivedRateBp: 3_000 + roll(3_000), monthlyThreshold: roll(4) * 100 }));
    const dealers = Array.from({ length: 1 + roll(3) }, (_, i) => ({ id: `d-${i}`, name: `딜러 ${i}`, kind: 'employee' as const, rates: Object.fromEntries(pharmas.map((p) => [p.id, roll(3_001)])) }));
    // 금액과 최소 금액이 좁은 범위라 같을 때와 1원 모자랄 때가 자주 나온다
    const prescriptions = Array.from({ length: roll(16) }, (_, i) => rx(`r${i}`, `d-${roll(dealers.length)}`, `p-${roll(pharmas.length)}`, `거래처 ${roll(4)}`, roll(120), { verified: roll(5) > 0, month: ['2026-10', MONTH][roll(2)]! }));
    const minimums = pharmas.flatMap((p) => ['2026-09', '2026-10', MONTH, '2026-12'].filter(() => roll(3) === 0).map((from) => ({ pharmaId: p.id, from, amount: roll(4) * 50 })));
    const d: Dataset = { pharmas, dealers, prescriptions, minimums, confirmed: {} };
    for (const month of ['2026-10', MONTH]) {
      const { rows } = settleMonth(d, month);
      excluded += rows.filter((r) => r.excludedAmount).length;
      assert.deepEqual(Object.fromEntries(rows.map((r) => [`${r.dealerId}/${r.pharmaName}`, [r.thresholdMet, r.prescriptionAmount, r.excludedAmount, r.received, r.payout, r.companyMargin]])), slow(d, month), `${round} ${month} ${JSON.stringify(d)}`);
    }
  }
  assert.ok(excluded > 500, String(excluded));
});

const open = async (t: TestContext) => {
  const db = await openDb(data());
  t.after(db.drop);
  return db;
};
const totals = async (pool: Pool, month = MONTH) => JSON.parse((await call(await loadMonth(month, pool), as('owner'), undefined, month)).body).totals;
// 임꺽정 139,999: 62,999 / 46,661. 홍길동 1,010,000: 454,500 / 303,000
const BEFORE = { prescriptionAmount: 1_149_999, received: 517_499, payout: 349_661, companyMargin: 167_838 };
const AFTER = { prescriptionAmount: 1_050_000, excludedAmount: 99_999, received: 472_500, payout: 318_330, companyMargin: 154_170 };

test('저장소: 최소 금액을 넣으면 다음 요청부터 바뀌고, 확정의 판도 바뀐다. 다음 달부터의 것으로는 이 달이 바뀌지 않는다', async (t) => {
  const { pool } = await open(t);
  assert.deepEqual(await totals(pool), BEFORE);
  const first = monthVersion(await loadMonth(MONTH, pool));
  await setMinimum('p-a', '2026-12', 100_000, pool);
  assert.equal(monthVersion(await loadMonth(MONTH, pool)), first);
  await setMinimum('p-a', '2026-10', 100_000, pool);
  assert.deepEqual(await totals(pool), AFTER);
  const seen = monthVersion(await loadMonth(MONTH, pool));
  assert.notEqual(seen, first);
  // 같은 달에 다시 정하면 바꾼다. 0원이면 없던 때와 같다
  await setMinimum('p-a', '2026-10', 0, pool);
  assert.deepEqual(await totals(pool), BEFORE);
  await assert.rejects(confirm(MONTH, new Date(), pool, seen), { code: 'settlement_changed' });
  assert.equal((await pool.query('SELECT FROM pharma_minimums')).rowCount, 2);
});

test('저장소: 확정한 사본에 제외한 것이 남고, 뒤에 최소 금액이 바뀌어도 그대로다. 처방 담당에게는 나가지 않는다', async (t) => {
  const { pool } = await open(t);
  await setMinimum('p-a', MONTH, 100_000, pool);
  const before = settleMonth(await loadMonth(MONTH, pool), MONTH);
  const { body } = await getPrescriptions(MONTH, accountOf('prescriber'), pool);
  assert.ok(body.includes('작은약국'));
  assert.doesNotMatch(body, /xcluded|inimum|최소|제외|99999/);
  await confirm(MONTH, new Date('2026-12-01T00:00:00Z'), pool);
  await assert.rejects(setMinimum('p-a', MONTH, 1, pool), { code: 'month_confirmed' });
  await setMinimum('p-a', '2026-10', 1, pool);
  await setMinimum('p-a', '2026-12', 1, pool);
  const after = settleMonth(await loadMonth(MONTH, pool), MONTH);
  assert.deepEqual(after.rows, before.rows);
  assert.deepEqual(await totals(pool), AFTER);
  const texts = async (status: 'draft' | 'confirmed') => Promise.all(ROLES.map(async (h) => (await call(status === 'draft' ? data() : confirmMonth(data(), MONTH, new Date()), h, 'csv')).body.replace(/확정 전|확정/, '')));
  assert.deepEqual(await texts('confirmed'), await texts('draft'));
});

test('저장소: 틀린 제약사, 달, 금액은 거절하고, DB 도 받지 않는다', async (t) => {
  const { pool } = await open(t);
  for (const [args, code] of [[['p-x', MONTH, 1], 'pharma_invalid'], [['', MONTH, 1], 'pharma_invalid'], [['p-a', '2026-13', 1], 'month_invalid'], [['p-a', '', 1], 'month_invalid'], [['p-a', MONTH, -1], 'minimum_invalid'], [['p-a', MONTH, 0.5], 'minimum_invalid'], [['p-a', MONTH, NaN], 'minimum_invalid'], [['p-a', MONTH, 100_000_000_001], 'minimum_invalid']] as [[string, string, number], ErrorCode][])
    await assert.rejects(setMinimum(...args, pool), { code }, JSON.stringify(args));
  for (const values of ["('p-a', '2026-11', -1)", "('p-a', '2026-11', 100000000001)", "('p-a', '2026-13', 1)", "('p-x', '2026-11', 1)"]) await assert.rejects(pool.query(`INSERT INTO pharma_minimums VALUES ${values}`), values);
  assert.equal((await pool.query('SELECT FROM pharma_minimums')).rowCount, 0);
});

test('명령: 제약사, 시작 달, 금액으로 정하고, 틀리면 까닭을 말하며 실패한다', async (t) => {
  const { pool, url } = await open(t);
  const run = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/server/minimum-cli.ts', import.meta.url)), ...args], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: url } });
  const done = run('p-a', MONTH, '100000');
  assert.deepEqual([done.status, done.stdout.trim()], [0, '알파제약의 최소 정산 금액을 2026-11부터 100,000원으로 정했습니다.']);
  assert.deepEqual(await totals(pool), AFTER);
  assert.equal(run('p-a', '2026-12', '0').stdout.trim(), '알파제약의 최소 정산 금액을 2026-12부터 없앴습니다.');
  await confirm(MONTH, new Date(), pool);
  for (const [args, why] of [[['p-a', MONTH, '1'], '확정된 월'], [[], '제약사'], [['p-a'], '2026-11 형식'], [['p-a', '2026-12'], '최소 정산 금액'], [['p-a', '2026-12', ''], '최소 정산 금액'], [['p-a', '2026-12', '10만'], '최소 정산 금액'], [['p-a', '2026-12', '1e3'], '최소 정산 금액'], [['p-a', '2026-12', '1', '2'], '최소 정산 금액']] as const) {
    const out = run(...args);
    assert.deepEqual([out.status, out.stdout], [1, ''], args.join());
    assert.ok(out.stderr.startsWith('정하지 못했습니다') && out.stderr.includes(why), `${args.join()}: ${out.stderr}`);
  }
});
