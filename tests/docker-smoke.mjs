// CI에서 앱 컨테이너의 /app을 기준으로 표준 입력을 통해 실행한다.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const load = (file) => import(pathToFileURL(resolve(file)).href);
const { ACCOUNTS, homeOf } = await load('src/lib/accounts.ts');
const { appPool } = await load('src/server/db.ts');
const { readSeed } = await load('src/server/setup.ts');
const { loadMonth } = await load('src/server/store.ts');
const db = appPool();
const sorted = (items) => items.toSorted((a, b) => a.id.localeCompare(b.id));

try {
  const seed = readSeed();
  const { rows: accounts } = await db.query('SELECT id, name, role, dealer_id FROM demo_accounts');
  assert.equal(accounts.length, 14);
  assert.deepEqual(sorted(accounts), sorted(ACCOUNTS.map(({ id, name, role, dealerId }) => ({ id, name, role, dealer_id: dealerId || null }))));
  const november = await loadMonth('2026-11');
  assert.equal(november.pharmas.length, 6);
  assert.equal(november.dealers.length, 10);
  assert.equal(november.dealers.reduce((n, d) => n + Object.keys(d.rates).length, 0), 28);
  assert.deepEqual(sorted(november.pharmas), sorted(seed.pharmas));
  assert.deepEqual(sorted(november.dealers), sorted(seed.dealers));
  const { rows } = await db.query('SELECT id, month, dealer_id AS "dealerId", pharma_id AS "pharmaId", hospital, amount, verified FROM prescriptions');
  assert.equal(rows.length, 40);
  assert.equal(rows.filter(r => r.month === '2026-10').length, 11);
  assert.equal(rows.filter(r => r.month === '2026-11').length, 29);
  assert.deepEqual(sorted(rows), sorted(seed.prescriptions));
  assert.deepEqual((await loadMonth('2026-10')).confirmed, seed.confirmed);
  console.log('DB matches seed: 14 accounts, 6 pharmas, 10 dealers, 28 rates, 40 prescriptions and October snapshot');
} finally {
  await db.end();
}

const base = 'http://127.0.0.1:3000/api';
for (const account of ACCOUNTS) {
  const { id, password } = account;
  const response = await fetch(base + '/session', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, password }),
  });
  assert.equal(response.status, 200, id);
  assert.equal((await response.json()).home, homeOf(account, '2026-11'));
  const cookie = response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  assert.ok(cookie.includes('settlement_access='), id);
  if (id === 'owner') {
    for (const [month, status, count] of [['2026-10', 'confirmed', 9], ['2026-11', 'draft', 25]]) {
      const result = await fetch(base + '/settlements/' + month, { headers: { cookie } });
      assert.equal(result.status, 200);
      const data = await result.json();
      assert.equal(data.status, status);
      assert.equal(data.rows.length, count);
      if (status === 'draft') {
        assert.equal(data.totals.received, 15300173);
        assert.equal(data.totals.payout, 10398573);
        assert.equal(data.totals.companyMargin, 4901600);
      }
    }
  }
  const logout = await fetch(base + '/session', { method: 'DELETE', headers: { cookie } });
  assert.equal(logout.status, 204, id);
}
console.log('All 14 logins, October/November settlement rows and November totals passed');
