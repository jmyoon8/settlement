import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { settleMonth } from '../src/domain/settle.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { migrate, readSeed, seedIfEmpty } from '../src/server/setup.ts';
import { loadMonth } from '../src/server/store.ts';
import { openDb } from './db.ts';
import { smallData } from './fixtures.ts';

const open = async (t: TestContext, ...data: Parameters<typeof openDb>) => {
  const db = await openDb(...data);
  t.after(db.drop);
  return db;
};
test('초기화를 반복해도 로그인 화면의 체험 계정이 DB에 한 번씩만 있다', async (t) => {
  const { pool } = await open(t);
  await migrate(pool);
  const { rows } = await pool.query('SELECT id, name, role, dealer_id FROM demo_accounts');
  assert.equal(rows.length, 14);
  for (const { id, name, role, dealerId } of ACCOUNTS) {
    assert.deepEqual(rows.find((row) => row.id === id), { id, name, role, dealer_id: dealerId || null });
  }
});

const run = (file: string, url: string | undefined, ...args: string[]) => {
  // 시험에는 DATABASE_URL 이 없다(tests/test-env.ts). 이 명령에만 시험용 주소를 준다
  return spawnSync(process.execPath, [fileURLToPath(new URL(`../src/server/${file}`, import.meta.url)), ...args], { encoding: 'utf8', env: url ? { ...process.env, DATABASE_URL: url } : process.env });
};
const dump = async (pool: Pool) => {
  const out: unknown[] = [];
  for (const table of ['pharmas', 'dealers', 'dealer_rates', 'prescriptions', 'confirmed_settlements', 'confirmed_rows']) out.push((await pool.query(`SELECT * FROM ${table} ORDER BY 1, 2`)).rows);
  return JSON.stringify(out);
};

test('준비 명령: 표를 만들고 예시 자료를 넣는다. 다시 돌려도 있는 자료를 바꾸지 않는다', async (t) => {
  const { pool, url } = await open(t);
  const first = run('setup-cli.ts', url);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /예시 자료를 넣었습니다/);
  const { rows } = await pool.query('SELECT (SELECT count(*)::int FROM pharmas) AS pharmas, (SELECT count(*)::int FROM dealers) AS dealers, (SELECT count(*)::int FROM prescriptions) AS prescriptions, (SELECT count(*)::int FROM confirmed_rows) AS copies');
  assert.deepEqual({ ...rows[0] }, { pharmas: 6, dealers: 10, prescriptions: 40, copies: 9 });

  await pool.query("UPDATE prescriptions SET amount = 7 WHERE id = (SELECT min(id) FROM prescriptions WHERE month = '2026-11')");
  const kept = await dump(pool);
  const again = run('setup-cli.ts', url);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /이미 자료가 있어/);
  assert.equal(await dump(pool), kept);
});

test('준비 명령: 표 하나에만 자료가 있어도 비어 있지 않은 것으로 본다', async (t) => {
  const { pool } = await open(t);
  await pool.query("INSERT INTO dealers VALUES ('d-1', '있던딜러', 'employee')");
  const kept = await dump(pool);
  assert.equal(await seedIfEmpty(pool, readSeed), false);
  assert.equal(await dump(pool), kept);
});

test('준비 명령: 여럿이 함께 돌려도 표와 자료는 한 번만 생긴다', async (t) => {
  const { pool } = await open(t);
  await Promise.all(Array.from({ length: 4 }, () => migrate(pool)));
  const seeded = await Promise.all(Array.from({ length: 4 }, () => seedIfEmpty(pool, smallData)));
  assert.deepEqual(seeded.toSorted(), [false, false, false, true]);
  assert.equal((await pool.query('SELECT FROM prescriptions')).rowCount, 4);
});

test('확정 명령: 한 번만 확정하고, 못 하면 실패로 끝나며 기록을 건드리지 않는다', async (t) => {
  const { pool, url } = await open(t, { ...readSeed(), confirmed: {} });
  const before = await dump(pool);
  for (const args of [[], ['2026-13'], ['2026-12']]) {
    const out = run('confirm-cli.ts', url, ...args);
    assert.equal(out.status, 1, args.join());
    assert.match(out.stderr, /확정하지 못했습니다/);
    assert.equal(await dump(pool), before);
  }
  const done = run('confirm-cli.ts', url, '2026-10');
  assert.deepEqual([done.status, done.stdout], [0, '2026-10 정산을 확정했습니다.\n'], done.stderr);
  const saved = await dump(pool);
  assert.deepEqual((await loadMonth('2026-10', pool)).confirmed['2026-10']?.rows, settleMonth({ ...readSeed(), confirmed: {} }, '2026-10').rows);
  const again = run('confirm-cli.ts', url, '2026-10');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /확정된 월은 변경할 수 없습니다/);
  assert.equal(await dump(pool), saved);
});

test('명령: DATABASE_URL 이 없거나 못 붙으면 까닭을 말하고 실패로 끝난다. 비밀번호는 찍지 않는다', () => {
  for (const [file, ...args] of [['setup-cli.ts'], ['confirm-cli.ts', '2026-10']] as const) {
    const missing = run(file, undefined, ...args);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /DATABASE_URL/);
    const down = run(file, 'postgres://app-user:hidden-word@127.0.0.1:1/x', ...args);
    assert.equal(down.status, 1);
    assert.match(down.stderr, /ECONNREFUSED/);
    assert.ok(!`${down.stdout}${down.stderr}`.includes('hidden-word'));
  }
});
