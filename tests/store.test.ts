import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { ERRORS } from '../src/domain/errors.ts';
import type { Dataset } from '../src/domain/types.ts';
import { getMe, getSettlement } from '../src/server/api.ts';
import { createPool } from '../src/server/db.ts';
import { readSeed } from '../src/server/setup.ts';
import { confirm, dealerName, loadMonth } from '../src/server/store.ts';
import { openDb } from './db.ts';
import { as, MONTH, rx, smallData } from './fixtures.ts';

const AT = new Date('2026-12-01T00:00:00.007Z');
const invalid = { name: 'AppError', code: 'data_invalid' };
const open = async (t: TestContext, data: Dataset = smallData()) => {
  const db = await openDb(data);
  t.after(db.drop);
  return db.pool;
};
const ask = async (pool: Pool, headers = as('owner'), month = MONTH) => JSON.parse((await getSettlement({ month, headers }, (m) => loadMonth(m, pool))).body);
const addRx = (pool: Pool, id: string, amount: number, month = MONTH) =>
  pool.query('INSERT INTO prescriptions (id, month, dealer_id, pharma_id, hospital, amount, verified) VALUES ($1, $2, $3, $4, $5, $6, true)', [id, month, 'd-x1', 'p-a', '하늘의원', amount]);

test('저장소: DB 에서 읽은 두 달의 응답이 예시 자료 파일로 만든 것과 글자 하나까지 같다', async (t) => {
  const seed = readSeed();
  const pool = await open(t, seed);
  for (const month of ['2026-10', '2026-11'])
    for (const headers of [as('owner'), as('accountant'), as('viewer'), as('dealer', 'd-02')])
      for (const format of ['json', 'csv']) assert.deepEqual(plain(await getSettlement({ month, headers, format }, (m) => loadMonth(m, pool))), plain(await getSettlement({ month, headers, format }, () => seed)), `${month} ${headers['x-role']} ${format}`);
});
/** 판은 읽은 자료의 지문이다. 파일은 두 달을 함께 담고 있어 DB 에서 한 달만 읽은 것과 다르다 */
const plain = (res: { body: string }) => ({ ...res, body: res.body.replace(/,"version":"[^"]+"/, '') });

test('저장소: 물은 달의 처방만 읽고, 확정한 달이면 사본과 명단만 읽는다', async (t) => {
  const data = smallData();
  data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 1, { month: '2026-10' }));
  const pool = await open(t, data);
  assert.deepEqual((await loadMonth(MONTH, pool)).prescriptions.map((p) => p.id), ['r1', 'r2', 'r3', 'r4']);
  await confirm(MONTH, AT, pool);
  const confirmed = await loadMonth(MONTH, pool);
  assert.deepEqual([confirmed.prescriptions, Object.keys(confirmed.confirmed), confirmed.dealers.map((d) => d.id)], [[], [MONTH], ['d-x1', 'd-x2']]);
});

test('저장소: 읽은 자료와 계산 결과는 얼어 있다', async (t) => {
  const pool = await open(t);
  const draft = await loadMonth(MONTH, pool);
  assert.throws(() => { draft.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 1)); }, TypeError);
  assert.throws(() => { draft.dealers[0]!.rates['p-a'] = 1; }, TypeError);
  await confirm(MONTH, AT, pool);
  const data = await loadMonth(MONTH, pool);
  assert.throws(() => { data.confirmed[MONTH]!.rows[0]!.payout = 0; }, TypeError);
});

test('저장소: 자료가 그대로면 앞에 읽은 것을 쓰고, 바뀌면 다음 요청에서 바로 다시 읽는다', async (t) => {
  const pool = await open(t);
  const first = await loadMonth(MONTH, pool);
  assert.equal(await loadMonth(MONTH, pool), first);
  assert.equal((await ask(pool)).totals.payout, 313_320);
  // 600,011 × 30% = 180,003.3 → 180,003 / 133,320 과 더해 313,323
  await pool.query("UPDATE prescriptions SET amount = 600011 WHERE id = 'r1'");
  assert.notEqual(await loadMonth(MONTH, pool), first);
  assert.equal((await ask(pool)).totals.payout, 313_323);
  await pool.query("UPDATE dealers SET name = '홍길순' WHERE id = 'd-x1'");
  assert.ok((await ask(pool)).rows.some((r: { dealerName: string }) => r.dealerName === '홍길순'));
  await confirm(MONTH, AT, pool);
  assert.equal((await ask(pool)).status, 'confirmed');
});

test('저장소: 여러 번 나눠 읽어도 한 시점의 자료다. 읽는 사이에 바뀐 값이 섞이지 않는다', async (t) => {
  // 율과 금액을 늘 함께 바꾼다. 다른 시점의 것을 섞어 읽으면 둘이 어긋난다
  const pool = await open(t);
  let writing = true;
  const writer = (async () => {
    for (let n = 1; writing; n++)
      await pool.query(`WITH a AS (UPDATE dealer_rates SET rate_bp = ${n % 3000} WHERE dealer_id = 'd-x1' AND pharma_id = 'p-a') UPDATE prescriptions SET amount = ${n % 3000} WHERE id = 'r1'`);
  })();
  const seen = new Set<number>();
  try {
    for (let i = 0; i < 300; i++) {
      const data = await loadMonth(MONTH, pool);
      const [rate, amount] = [data.dealers.find((d) => d.id === 'd-x1')!.rates['p-a']!, data.prescriptions.find((p) => p.id === 'r1')!.amount];
      if (amount !== 600_001) assert.equal(rate, amount);
      seen.add(amount);
    }
  } finally {
    writing = false;
    await writer;
  }
  assert.ok(seen.size > 10, `바뀐 값을 ${seen.size}가지만 봤다`);
});

test('저장소: 처방 10만 건도 한 번 읽은 뒤에는 바로 답한다', async (t) => {
  const dealers = Array.from({ length: 200 }, (_, i) => ({ id: `d-${i}`, name: `딜러${i}`, kind: 'employee' as const, rates: { p: 1000 } }));
  const prescriptions = Array.from({ length: 100_000 }, (_, i) => rx(`r${i}`, `d-${i % 200}`, 'p', `의원${i % 50}`, 1000 + (i % 7)));
  const pool = await open(t, { pharmas: [{ id: 'p', name: '알파제약', receivedRateBp: 4000, monthlyThreshold: 1 }], dealers, prescriptions, confirmed: {} });
  const time = async () => {
    const at = performance.now();
    const { body } = await getSettlement({ month: MONTH, headers: as('viewer') }, (m) => loadMonth(m, pool));
    return [performance.now() - at, body] as const;
  };
  const [cold, first] = await time();
  const [warm, second] = await time();
  assert.equal(second, first);
  assert.equal(JSON.parse(first).rows.length, 200);
  t.diagnostic(`처음 ${cold.toFixed(1)}ms, 다음 ${warm.toFixed(1)}ms`);
  assert.ok(warm < cold / 3, `처음 ${cold}ms, 다음 ${warm}ms`);
});

test('저장소: 안전한 정수가 아닌 bigint 는 근삿값으로 바꾸지 않고 멈춘다', async (t) => {
  const pool = await open(t);
  assert.deepEqual((await pool.query('SELECT 9007199254740991::bigint AS n')).rows[0], { n: 9_007_199_254_740_991 });
  for (const n of ['9007199254740992', '-9007199254740992', '9223372036854775807']) await assert.rejects(pool.query(`SELECT ${n}::bigint AS n`), invalid, n);
  // 제약 조건이 없는 옛 자료에서 큰 금액이 나와도 같다
  await pool.query('ALTER TABLE prescriptions DROP CONSTRAINT prescriptions_amount_check');
  await pool.query("UPDATE prescriptions SET amount = 9007199254740993 WHERE id = 'r1'");
  await assert.rejects(loadMonth(MONTH, pool), invalid);
});

test('명단에서 빠진 딜러: DB 에서도 확정한 달의 자기 줄만 보고, 다른 달과 남의 ID 는 막힌다', async (t) => {
  // 확정 사본에만 남은 딜러. 사본에는 외래키가 없다
  const pool = await open(t);
  await confirm(MONTH, AT, pool);
  const old = (await loadMonth(MONTH, pool)).confirmed;
  const gone = await open(t, { ...smallData(), dealers: smallData().dealers.slice(0, 1), prescriptions: [], confirmed: old });
  const mine = await ask(gone, as('dealer', 'd-x2'));
  assert.deepEqual(mine.rows.map((r: { dealerId: string; payout: number }) => [r.dealerId, r.payout]), [['d-x2', 133_320]]);
  assert.equal((await ask(gone, as('dealer', 'd-x2'), '2026-12')).error.code, 'dealer_unknown');
  assert.equal((await ask(gone, as('dealer', 'd-x9'))).error.code, 'dealer_unknown');
});

test('내 이름: 딜러는 명단의 이름을 받고, 명단에 없으면 계정의 이름을 받는다', async (t) => {
  const pool = await open(t);
  const me = async (dealerId: string) => JSON.parse((await getMe({ role: 'dealer', dealerId, name: '딜러 1' }, (id) => dealerName(id, pool))).body).name;
  assert.deepEqual([await me('d-x1'), await me('d-x9')], ['홍길동', '딜러 1']);
});

// 확정: 원천이 바뀌어도 그대로여야 한다
test('확정: 뒤에 율과 이름이 바뀌어도 사본의 금액과 시각이 그대로다', async (t) => {
  const pool = await open(t, { ...readSeed(), confirmed: {} });
  await confirm('2026-10', AT, pool);
  const before = await ask(pool, as('owner'), '2026-10');
  await pool.query("UPDATE pharmas SET received_rate_bp = 9000, monthly_threshold = 0, name = name || '2'");
  await pool.query("UPDATE dealers SET name = '바뀐이름'");
  await pool.query('UPDATE dealer_rates SET rate_bp = 1');
  const body = await ask(pool, as('owner'), '2026-10');
  assert.deepEqual([body.status, body.confirmedAt], ['confirmed', '2026-12-01T00:00:00.007Z']);
  assert.deepEqual(body.totals, { prescriptionAmount: 15_000_000, received: 1_349_999, payout: 909_308, companyMargin: 440_691 });
  assert.deepEqual(body, before);
  await assert.rejects(confirm('2026-10', AT, pool), { code: 'month_confirmed' });
});

test('확정: 못 하는 달이면 거절하고 아무것도 남기지 않는다', async (t) => {
  const pool = await open(t);
  for (const [month, code] of [['2026-13', 'month_invalid'], ['', 'month_invalid'], ['2026-12', 'month_empty']] as const) await assert.rejects(confirm(month, AT, pool), { code });
  // 줄을 넣은 뒤 머리에서 실패해도 줄이 남지 않는다
  await pool.query("CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''끊김''; END'");
  await pool.query('CREATE TRIGGER z_boom BEFORE INSERT ON confirmed_settlements FOR EACH ROW EXECUTE FUNCTION boom()');
  await assert.rejects(confirm(MONTH, AT, pool), /끊김/);
  await pool.query('DROP TRIGGER z_boom ON confirmed_settlements');
  assert.equal((await pool.query('SELECT FROM confirmed_rows')).rowCount, 0);
  assert.equal((await ask(pool)).status, 'draft');
  await confirm(MONTH, AT, pool);
  assert.equal((await ask(pool)).status, 'confirmed');
});

// 임꺽정·알파제약: 400,003 × 45% = 180,001 / × 33.33% = 133,320 / 회사 수익 46,681. position 0 이다. 1 은 기준 미충족인 홍길동·베타약품
const TAMPERED: [string, string][] = [
  ['지급액 1원', 'UPDATE confirmed_rows SET payout = payout + 1 WHERE position = 0'],
  ['회사 수익 1원', 'UPDATE confirmed_rows SET company_margin = company_margin - 1 WHERE position = 0'],
  ['지급액 1원을 회사 수익에서 옮김', 'UPDATE confirmed_rows SET payout = 133321, company_margin = 46680 WHERE position = 0'],
  ['받은 돈과 회사 수익을 1원씩 올림', 'UPDATE confirmed_rows SET received = 180002, company_margin = 46682 WHERE position = 0'],
  ['제약사 율만 1bp', 'UPDATE confirmed_rows SET received_rate_bp = 4501 WHERE position = 0'],
  ['딜러 율만 1bp', 'UPDATE confirmed_rows SET dealer_rate_bp = 3332 WHERE position = 0'],
  ['처방 금액만', 'UPDATE confirmed_rows SET prescription_amount = 500000 WHERE position = 0'],
  ['상한을 1원 넘음', 'UPDATE confirmed_rows SET prescription_amount = 100000000001 WHERE position = 1'],
  ['미충족 줄의 율이 범위 밖', 'UPDATE confirmed_rows SET dealer_rate_bp = -1 WHERE position = 1'],
  ['미충족인데 지급', 'UPDATE confirmed_rows SET received = 10, payout = 4, company_margin = 6 WHERE position = 1'],
  ['미충족을 충족으로', 'UPDATE confirmed_rows SET threshold_met = true WHERE position = 1'],
  ['음수', 'UPDATE confirmed_rows SET payout = -1, company_margin = received + 1 WHERE position = 0'],
  ['줄이 0개', 'DELETE FROM confirmed_rows'],
  ['같은 줄 두 번', "INSERT INTO confirmed_rows SELECT month, 9, dealer_id, dealer_name, pharma_name, '{다른의원}', prescription_amount, threshold_met, received_rate_bp, received, dealer_rate_bp, payout, company_margin FROM confirmed_rows WHERE position = 0"],
];
/** 트리거와 제약 조건을 꺼서 DB 를 직접 망가뜨린 때를 흉내 낸다 */
async function unlock(pool: Pool) {
  for (const table of ['confirmed_rows', 'confirmed_settlements']) await pool.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
  const { rows } = await pool.query("SELECT conname FROM pg_constraint WHERE conrelid = 'confirmed_rows'::regclass AND contype IN ('c', 'u')");
  for (const { conname } of rows) await pool.query(`ALTER TABLE confirmed_rows DROP CONSTRAINT "${conname}"`);
}

test('깨진 확정 사본: 앞에 읽어 둔 값이나 다시 계산한 값으로 답하지 않고 멈춘다', async (t) => {
  const pool = await open(t);
  await confirm(MONTH, AT, pool);
  assert.equal((await ask(pool)).status, 'confirmed');
  await unlock(pool);
  for (const [name, sql] of TAMPERED) {
    await pool.query('CREATE TABLE kept AS SELECT * FROM confirmed_rows');
    await pool.query(sql);
    await pool.query('UPDATE data_version SET version = gen_random_uuid()');
    await assert.rejects(loadMonth(MONTH, pool), invalid, name);
    assert.deepEqual(await ask(pool), { error: { code: 'data_invalid', message: ERRORS.data_invalid.message } }, name);
    await pool.query('DELETE FROM confirmed_rows');
    await pool.query('INSERT INTO confirmed_rows SELECT * FROM kept');
    await pool.query('DROP TABLE kept');
    await pool.query('UPDATE data_version SET version = gen_random_uuid()');
    assert.equal((await ask(pool)).totals.payout, 313_320, name);
  }
});

test('예전 확정 사본에 나중에 생긴 칸이 비어 있으면 그 칸 없이 읽는다', async (t) => {
  for (const [column, field] of [['hospitals', 'hospitals'], ['received_rate_bp', 'receivedRateBp'], ['dealer_rate_bp', 'dealerRateBp'], ['threshold_met', 'thresholdMet']] as const) {
    const pool = await open(t);
    await confirm(MONTH, AT, pool);
    await unlock(pool);
    await pool.query(`UPDATE confirmed_rows SET ${column} = NULL`);
    const rows = (await loadMonth(MONTH, pool)).confirmed[MONTH]!.rows;
    assert.ok(rows.length === 3 && rows.every((row) => !(field in row)), field);
  }
});

// DB 가 스스로 막는 것. 앱을 거치지 않고 psql 로 고쳐도 같다
const frozen = { code: '23001' };
test('불변: 확정 사본은 고치거나 지우거나 줄을 더할 수 없다', async (t) => {
  const pool = await open(t);
  await confirm(MONTH, AT, pool);
  for (const sql of [
    'UPDATE confirmed_rows SET payout = payout', 'DELETE FROM confirmed_rows', 'TRUNCATE confirmed_rows',
    'UPDATE confirmed_settlements SET confirmed_at = now()', 'DELETE FROM confirmed_settlements', 'TRUNCATE confirmed_settlements CASCADE',
    `INSERT INTO confirmed_rows VALUES ('${MONTH}', 9, 'd-x9', '새딜러', '알파제약', '{}', 0, false, 0, 0, 0, 0, 0)`,
  ]) await assert.rejects(pool.query(sql), frozen, sql);
  assert.equal((await ask(pool)).totals.payout, 313_320);
});

test('불변: 줄 없이 확정하거나, 확정 없이 줄만 남길 수 없다', async (t) => {
  const pool = await open(t);
  await assert.rejects(pool.query(`INSERT INTO confirmed_settlements VALUES ('${MONTH}', now())`), frozen);
  await assert.rejects(pool.query(`INSERT INTO confirmed_rows VALUES ('${MONTH}', 0, 'd-x1', '홍길동', '알파제약', '{}', 0, false, 0, 0, 0, 0, 0)`), { code: '23503' });
});

test('불변: 확정한 달의 처방은 더하거나 고치거나 지우거나 다른 달로 옮길 수 없고, 다른 달은 된다', async (t) => {
  const data = smallData();
  data.prescriptions.push(rx('r9', 'd-x1', 'p-a', '하늘의원', 1, { month: '2026-12' }));
  const pool = await open(t, data);
  await confirm(MONTH, AT, pool);
  await assert.rejects(addRx(pool, 'new', 1), frozen);
  for (const sql of [
    "UPDATE prescriptions SET amount = 1 WHERE id = 'r1'", "UPDATE prescriptions SET verified = true WHERE id = 'r4'", "DELETE FROM prescriptions WHERE id = 'r1'",
    "UPDATE prescriptions SET month = '2026-12' WHERE id = 'r1'", `UPDATE prescriptions SET month = '${MONTH}' WHERE id = 'r9'`, 'TRUNCATE prescriptions', 'TRUNCATE dealers CASCADE',
  ]) await assert.rejects(pool.query(sql), frozen, sql);
  await addRx(pool, 'ok', 1, '2026-12');
  await pool.query("UPDATE prescriptions SET amount = 2 WHERE id = 'r9'");
  await pool.query("DELETE FROM prescriptions WHERE id = 'r9'");
  assert.deepEqual((await loadMonth('2026-12', pool)).prescriptions.map((p) => p.id), ['ok']);
});

test('제약 조건: 계산이 거절하는 자료는 DB 에도 들어가지 않는다', async (t) => {
  const pool = await open(t);
  const rxSql = (over: Record<string, string>) => {
    const v = { id: "'n1'", month: `'${MONTH}'`, dealer_id: "'d-x1'", pharma_id: "'p-a'", hospital: "'하늘의원'", amount: '1', verified: 'true', ...over };
    return `INSERT INTO prescriptions (${Object.keys(v).join()}) VALUES (${Object.values(v).join()})`;
  };
  const [check, unique, foreign, empty] = ['23514', '23505', '23503', '23502'];
  const bad: [string, string][] = [
    ["INSERT INTO pharmas VALUES ('p-c', '알파제약', 1, 1)", unique],
    ["INSERT INTO pharmas VALUES ('p-a', '새제약', 1, 1)", unique],
    ["INSERT INTO pharmas VALUES ('p-c', '새제약', 10001, 1)", check],
    ["INSERT INTO pharmas VALUES ('p-c', '새제약', -1, 1)", check],
    ["INSERT INTO pharmas VALUES ('p-c', '새제약', 1, -1)", check],
    ["INSERT INTO pharmas VALUES ('p-c', '새제약', 1, 9007199254740992)", check],
    ["INSERT INTO dealers VALUES ('d-x1', '새딜러', 'employee')", unique],
    ["INSERT INTO dealers VALUES ('d-x3', '새딜러', 'boss')", check],
    ["INSERT INTO dealer_rates VALUES ('d-x2', 'p-b', 10001)", check],
    ["INSERT INTO dealer_rates VALUES ('d-x2', 'p-b', -1)", check],
    ["INSERT INTO dealer_rates VALUES ('d-x9', 'p-b', 1)", foreign],
    ["INSERT INTO dealer_rates VALUES ('d-x2', 'p-z', 1)", foreign],
    [rxSql({ id: "'r1'" }), unique],
    [rxSql({ dealer_id: "'d-x9'" }), foreign],
    [rxSql({ pharma_id: "'p-z'" }), foreign],
    [rxSql({ amount: '-1' }), check],
    [rxSql({ amount: '100000000001' }), check],
    [rxSql({ verified: 'NULL' }), empty],
    ...['2026-1', '2026-13', '2026-00', '2026/11', '', '2026-11 ', '２０２６-１１'].map((m): [string, string] => [rxSql({ month: `'${m}'` }), check]),
    ...['', ' ', '\t\n', '\u00A0\u3000\uFEFF'].map((h): [string, string] => [rxSql({ hospital: `'${h}'` }), check]),
    ['DELETE FROM data_version; INSERT INTO data_version VALUES (false)', check],
  ];
  for (const [sql, code] of bad) await assert.rejects(pool.query(sql), { code }, sql);
  await pool.query(rxSql({ amount: '100000000000' }));
  await pool.query(rxSql({ id: "'n2'", amount: '0' }));
});

// 진짜로 함께 돌린다. 잠그는 줄을 빼면 실패한다
const waiting = async (pool: Pool, count: number) => {
  for (let i = 0; i < 200; i++) {
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND cardinality(pg_blocking_pids(pid)) > 0 AND query NOT LIKE '%pg_stat_activity%' AND EXISTS (SELECT FROM pg_locks l WHERE l.pid = pg_stat_activity.pid AND l.relation IN ('data_version'::regclass, 'confirmed_rows'::regclass))");
    if (rows[0].n >= count) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail(`${count}개가 기다리지 않는다`);
};
const outcome = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e));

test('동시 확정: 여럿이 함께 확정해도 하나만 성공하고 사본은 하나다', async (t) => {
  const pool = await open(t);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => outcome(confirm(MONTH, new Date(AT.getTime() + i * 1000), pool))));
  assert.deepEqual(results.toSorted(), [...Array(7).fill('month_confirmed'), 'ok']);
  const { confirmedAt, rows } = (await loadMonth(MONTH, pool)).confirmed[MONTH]!;
  assert.equal(confirmedAt, new Date(AT.getTime() + results.indexOf('ok') * 1000).toISOString());
  assert.equal(rows.length, 3);
});

test('동시 확정: 먼저 시작한 처방 변경이 끝나기를 기다렸다가 그 금액까지 확정한다', async (t) => {
  const pool = await open(t);
  const writer = await pool.connect();
  try {
    await writer.query('BEGIN');
    await writer.query("UPDATE prescriptions SET amount = 600011 WHERE id = 'r1'");
    const confirming = outcome(confirm(MONTH, AT, pool));
    await waiting(pool, 1);
    await writer.query('COMMIT');
    assert.equal(await confirming, 'ok');
  } finally {
    writer.release();
  }
  assert.equal((await ask(pool)).totals.payout, 313_323);
});

test('동시 확정: 확정하는 사이에 들어온 처방 변경은 확정이 끝난 뒤 거절된다', async (t) => {
  const pool = await open(t);
  const blocker = await pool.connect();
  try {
    // 확정이 읽기를 마치고 사본을 넣는 자리에서 멈추게 한다
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE confirmed_rows IN SHARE MODE');
    const confirming = outcome(confirm(MONTH, AT, pool));
    await waiting(pool, 1);
    const adding = outcome(addRx(pool, 'late', 1_000_000));
    const cutting = outcome(pool.query("DELETE FROM prescriptions WHERE id = 'r1'"));
    await waiting(pool, 3);
    await blocker.query('COMMIT');
    assert.deepEqual(await Promise.all([confirming, adding, cutting]), ['ok', '23001', '23001']);
  } finally {
    blocker.release();
  }
  const { rows } = await pool.query('SELECT id FROM prescriptions ORDER BY id');
  assert.deepEqual(rows.map((r) => r.id), ['r1', 'r2', 'r3', 'r4']);
});

test('동시 확정: 처방을 넣는 여럿과 겹쳐도, 들어간 처방의 합과 사본의 금액이 같다', async (t) => {
  for (let round = 0; round < 5; round++) {
    const pool = await open(t);
    const adds = Array.from({ length: 30 }, (_, i) => outcome(addRx(pool, `n${i}`, 1000 + i)));
    const confirming = outcome(confirm(MONTH, AT, pool));
    adds.push(...Array.from({ length: 30 }, (_, i) => outcome(addRx(pool, `m${i}`, 1000 + i))));
    const results = await Promise.all(adds);
    assert.equal(await confirming, 'ok');
    assert.deepEqual(results.filter((r) => r !== 'ok' && r !== '23001'), []);
    const { rows } = await pool.query('SELECT (SELECT sum(amount)::bigint FROM prescriptions WHERE verified) AS source, (SELECT sum(prescription_amount)::bigint FROM confirmed_rows) AS copy');
    assert.equal(rows[0].copy, rows[0].source);
  }
});

// DB 에 못 붙을 때
const UNAVAILABLE = { error: { code: 'data_unavailable', message: '정산 자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주십시오.' } };
const failing = async (pool: Pool) => {
  const logs: string[] = [];
  const res = await getSettlement({ month: MONTH, headers: as('owner') }, (m) => loadMonth(m, pool), (line) => logs.push(line));
  assert.deepEqual([res.status, res.headers, JSON.parse(res.body)], [503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, UNAVAILABLE]);
  assert.equal(logs.length, 1);
  assert.match(logs[0]!, /^\[settlement\] data_unavailable/);
  for (const secret of ['비밀', '%EB', 'app-user']) assert.ok(!`${logs.join()}${res.body}`.includes(secret), secret);
};

test('DB 에 못 붙으면 정해진 문장으로 답하고, 접속 정보는 응답에도 로그에도 없다', async () => {
  await failing(createPool('postgres://app-user:비밀@127.0.0.1:1/settlement'));
});

test('DB 가 대답하지 않으면 3초쯤 뒤에 그만 기다린다', async (t) => {
  const silent = createServer(() => {});
  await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
  t.after(() => silent.close());
  const at = performance.now();
  await failing(createPool(`postgres://app-user:비밀@127.0.0.1:${(silent.address() as { port: number }).port}/settlement`));
  const took = performance.now() - at;
  assert.ok(took > 2000 && took < 5000, `${took}ms`);
});

test('읽거나 확정하다가 연결이 끊겨도 서버가 죽지 않고, 다음 요청은 새로 붙는다', async (t) => {
  const pool = await open(t);
  const kill = () => pool.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = current_database() AND EXISTS (SELECT FROM pg_locks l WHERE l.pid = pg_stat_activity.pid AND l.relation = \'confirmed_rows\'::regclass AND NOT l.granted)');
  const blocker = await pool.connect();
  await blocker.query('BEGIN');
  await blocker.query('LOCK TABLE confirmed_rows IN SHARE MODE');
  const confirming = outcome(confirm(MONTH, AT, pool));
  await waiting(pool, 1);
  await kill();
  assert.equal(await confirming, 'data_unavailable');
  await blocker.query('COMMIT');
  blocker.release();
  assert.equal((await ask(pool)).status, 'draft');
  await confirm(MONTH, AT, pool);
});
