import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmMonth } from '../src/domain/settle.ts';
import { getSettlement } from '../src/server/api.ts';
import { as, MONTH, smallData } from './fixtures.ts';

// 딜러로 좁히기(?dealer=)는 이미 볼 수 있는 줄을 줄일 뿐, 볼 수 있는 것을 늘리지 않는다
const ask = (headers: ReturnType<typeof as>, dealer?: string, format = 'json', data = smallData()) =>
  getSettlement({ month: MONTH, format, dealer, headers }, () => data);

const TOTALS: Record<string, object> = {
  owner: { prescriptionAmount: 400_003, received: 180_001, payout: 133_320, companyMargin: 46_681 },
  accountant: { prescriptionAmount: 400_003, received: 180_001, payout: 133_320 },
  viewer: { payout: 133_320 },
};

for (const role of ['owner', 'accountant', 'viewer'])
  test(`${role}: 한 딜러로 좁히면 그 딜러 줄만 남고 합계도 그 줄의 합이다`, async () => {
    const all = JSON.parse((await ask(as(role))).body);
    const one = JSON.parse((await ask(as(role), 'd-x2')).body);
    assert.deepEqual(one.columns, all.columns);
    assert.deepEqual(one.rows, all.rows.filter((r: { dealerId: string }) => r.dealerId === 'd-x2'));
    assert.equal(one.rows.length, 1);
    assert.deepEqual(one.totals, TOTALS[role]);
    // 알림은 그 달 전체의 소식이라 좁혀도 같다
    assert.equal(one.notification, all.notification);
  });

test('CSV 와 확정한 달도 똑같이 좁힌다', async () => {
  const confirmed = confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'));
  const csv = (await ask(as('owner'), 'd-x2', 'csv', confirmed)).body;
  assert.ok(csv.includes('임꺽정') && !csv.includes('홍길동') && !csv.includes('313,320'));
  assert.equal(JSON.parse((await ask(as('owner'), 'd-x2', 'json', confirmed)).body).status, 'confirmed');

  // 명단에서 빠진 딜러도 확정한 달에는 좁혀 볼 수 있다
  const gone = { ...confirmed, dealers: confirmed.dealers.filter((d) => d.id !== 'd-x2') };
  assert.equal(JSON.parse((await ask(as('owner'), 'd-x2', 'json', gone)).body).rows.length, 1);
});

test('딜러가 조건에 남의 ID 를 넣어도 자기 줄만 나간다', async () => {
  for (const format of ['json', 'csv']) assert.deepEqual(await ask(as('dealer', 'd-x2'), 'd-x1', format), await ask(as('dealer', 'd-x2'), undefined, format));
});

test('CSV 이름에 역할과 좁힌 딜러가 있어 파일이 섞이지 않는다', async () => {
  const name = async (dealer?: string) => (await ask(as('owner'), dealer, 'csv')).headers['content-disposition'];
  assert.equal(await name(), 'attachment; filename="settlement-2026-11-owner.csv"');
  assert.equal(await name('d-x2'), 'attachment; filename="settlement-2026-11-owner-d-x2.csv"');
});

test('모르는 딜러로 좁히면 거절하고, 빈 조건은 전체다', async () => {
  assert.equal((await ask(as('owner'), 'd-x9')).status, 403);
  assert.deepEqual(await ask(as('owner'), ''), await ask(as('owner')));
});
