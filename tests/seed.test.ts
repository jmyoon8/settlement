import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { confirmMonth, settleMonth } from '../src/domain/settle.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { DEALERS, LATEST_MONTH, MONTHS } from '../src/lib/routes.ts';
import { loadDataset, saveConfirmed, SEED_PATH } from '../src/server/store.ts';
import { as, call } from './fixtures.ts';

const temp = mkdtempSync(join(tmpdir(), 'settlement-'));
after(() => rmSync(temp, { recursive: true }));
// 실제 확정 기록이 생겨도 흔들리지 않게 확정한 달이 없는 기록을 준다
const NONE = join(temp, 'none.json');
writeFileSync(NONE, '{}');
const seed = () => loadDataset(SEED_PATH, NONE);
const met = (month: string) => Object.fromEntries(settleMonth(seed(), month).rows.map((r) => [r.pharmaName, r.thresholdMet]));
const totals = (month: string) => JSON.parse(call(seed(), as('owner'), undefined, month).body).totals;

test('예시 자료: 두 달 모두 기준 미달·같음·1원 초과가 있고 합계가 따로 검산한 값과 같다', () => {
  // 10월: 한빛 3,000,001(1원 초과) · 누리 10,000,000(같음) · 다온 1,999,999(1원 미달)
  assert.deepEqual(met('2026-10'), { 한빛제약: true, 누리바이오: false, 다온약품: false });
  assert.deepEqual(totals('2026-10'), { prescriptionAmount: 15_000_000, received: 1_349_999, payout: 909_308, companyMargin: 440_691 });
  // 11월: 누리 10,000,001(1원 초과) · 다온 2,000,000(같음) · 한빛 2,999,999(1원 미달) · 새로 거래하는 세 곳은 기준과 멀다
  assert.deepEqual(met('2026-11'), { 누리바이오: true, 다온약품: false, 한빛제약: false, 라온제약: true, 해솔바이오: true, 새봄파마: false });
  assert.deepEqual(totals('2026-11'), { prescriptionAmount: 46_745_170, received: 15_300_173, payout: 10_398_573, companyMargin: 4_901_600 });
});

test('예시 자료: 딜러 10명은 자기 줄만 받고 다른 딜러의 이름·거래처·ID 를 받지 않는다', () => {
  const data = seed();
  const payouts: Record<string, number> = {};
  for (const me of data.dealers) {
    const others = data.dealers.filter((d) => d.id !== me.id);
    const secrets = [...others.flatMap((d) => [d.id, d.name]), ...data.prescriptions.filter((p) => p.dealerId !== me.id).map((p) => p.hospital)];
    for (const month of ['2026-10', '2026-11'])
      for (const format of ['json', 'csv']) {
        const { status, body } = call(data, as('dealer', me.id), format, month);
        assert.equal(status, 200);
        for (const secret of secrets) assert.ok(!body.includes(secret), `${me.id} ${month} ${format}: ${secret}`);
      }
    payouts[me.id] = JSON.parse(call(data, as('dealer', me.id)).body).totals.payout;
  }
  assert.deepEqual(payouts, {
    'd-01': 1_230_133, 'd-02': 1_236_192, 'd-03': 883_965, 'd-04': 622_582, 'd-05': 1_338_002,
    'd-06': 1_167_443, 'd-07': 1_586_117, 'd-08': 1_552_702, 'd-09': 114_771, 'd-10': 666_666,
  });
});

test('예시 자료의 딜러마다 화면 주소와 로그인 계정이 하나씩 있다', () => {
  const ids = seed().dealers.map((d) => d.id);
  assert.deepEqual(DEALERS, ids);
  assert.deepEqual(ACCOUNTS.filter((a) => a.role === 'dealer').map((a) => a.dealerId), ids);
  assert.equal(new Set(ACCOUNTS.map((a) => a.id)).size, ACCOUNTS.length);
  assert.equal(new Set(ACCOUNTS.map((a) => a.password)).size, ACCOUNTS.length);
});

test('화면에서 고르는 달은 예시 자료에 있는 달과 같다', () => {
  assert.deepEqual(MONTHS, [...new Set(seed().prescriptions.map((p) => p.month))].toSorted());
  assert.equal(LATEST_MONTH, MONTHS.at(-1));
});

test('함께 낸 확정 기록은 10월 하나이고, 예시 자료로 계산한 줄과 같다', () => {
  const { confirmed } = loadDataset();
  assert.deepEqual(Object.keys(confirmed), ['2026-10']);
  assert.deepEqual(confirmed['2026-10']?.rows, settleMonth(seed(), '2026-10').rows);
});

test('확정 명령: 한 번만 확정하고, 못 하면 실패로 끝나며 기록을 건드리지 않는다', (t) => {
  // 실제 기록을 건드리지 않게 복사한 폴더에서 명령을 그대로 돌린다
  const dir = mkdtempSync(join(tmpdir(), 'settlement-'));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, 'data'));
  const record = join(dir, 'data', 'confirmed.json');
  writeFileSync(join(dir, 'data', 'seed.json'), readFileSync(SEED_PATH));
  writeFileSync(record, '{}');
  const run = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL('../src/server/confirm-cli.ts', import.meta.url)), ...args], { cwd: dir, encoding: 'utf8' });

  for (const args of [[], ['2026-13'], ['2026-12']]) {
    const out = run(...args);
    assert.equal(out.status, 1, args.join());
    assert.match(out.stderr, /확정하지 못했습니다/);
    assert.equal(readFileSync(record, 'utf8'), '{}');
  }
  assert.equal(run('2026-10').status, 0);
  const saved = readFileSync(record, 'utf8');
  assert.deepEqual(JSON.parse(saved)['2026-10'].rows, settleMonth(seed(), '2026-10').rows);
  assert.equal(run('2026-10').status, 1);
  assert.equal(readFileSync(record, 'utf8'), saved);
});

test('확정 기록 파일이 없거나 깨졌으면 다시 계산하지 않고 멈춘다', () => {
  assert.throws(() => loadDataset(SEED_PATH, join(temp, 'missing.json')), { code: 'data_invalid' });
  const broken = join(temp, 'broken.json');
  for (const text of ['', '{', 'null', '[]', '"x"', '{"2026-10":null}', '{"2026-10":{}}']) {
    writeFileSync(broken, text);
    assert.throws(() => loadDataset(SEED_PATH, broken), { code: 'data_invalid' }, text);
  }
});

test('확정 기록 파일: 확정한 뒤 원천 파일이 바뀌어도 다시 읽은 금액이 그대로다', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'settlement-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const [source, record] = [join(dir, 'source.json'), join(dir, 'record.json')];
  writeFileSync(source, readFileSync(SEED_PATH));
  writeFileSync(record, '{}');
  saveConfirmed(confirmMonth(loadDataset(source, record), '2026-10', new Date('2026-11-05T00:00:00Z')).confirmed, record);

  const changed = JSON.parse(readFileSync(source, 'utf8'));
  for (const p of changed.prescriptions) p.amount += 1_000_000;
  for (const p of changed.pharmas) p.receivedRateBp = 9000;
  writeFileSync(source, JSON.stringify(changed));

  const body = JSON.parse(call(loadDataset(source, record), as('owner'), undefined, '2026-10').body);
  assert.deepEqual([body.status, body.confirmedAt], ['confirmed', '2026-11-05T00:00:00.000Z']);
  assert.deepEqual(body.totals, { prescriptionAmount: 15_000_000, received: 1_349_999, payout: 909_308, companyMargin: 440_691 });
  assert.throws(() => confirmMonth(loadDataset(source, record), '2026-10', new Date()), { code: 'month_confirmed' });
});
