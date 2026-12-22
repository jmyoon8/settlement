import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/app/api/dashboard/[month]/route.ts';
import { confirmMonth } from '../src/domain/settle.ts';
import type { Dashboard, Settlement } from '../src/lib/settlement-api.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { getDashboard, getSettlement } from '../src/server/api.ts';
import { issueToken } from '../src/server/session.ts';
import { as, MONTH, smallData } from './fixtures.ts';

// 화면은 셈하지 않는다. 대시보드 API 와 정산 API 의 total 이 묶은 값을 주고, 화면은 그리기만 한다
type Who = ReturnType<typeof as>;
const board = (headers: Who, data = smallData()): Dashboard => JSON.parse(getDashboard({ month: MONTH, headers }, () => data).body);
const list = (headers: Who, dealer?: string): Settlement => JSON.parse(getSettlement({ month: MONTH, format: 'json', dealer, headers }, () => smallData()).body);
const ROLES: [string, Who][] = [['owner', as('owner')], ['accountant', as('accountant')], ['viewer', as('viewer')], ['dealer', as('dealer', 'd-x2')]];
const live = async (id: string | null, month = MONTH, query = '', extra: Record<string, string> = {}) => {
  const headers: Record<string, string> = id ? { ...extra, cookie: `settlement_session=${issueToken(id)}` } : extra;
  return GET(new Request(`http://localhost/api/dashboard/${month}${query}`, { headers }), { params: Promise.resolve({ month }) });
};

test('대시보드 API: 역할마다 다르고, 그 역할이 보는 칸으로만 만든다', () => {
  const titles = (d: Dashboard) => [d.focus, d.tiles.map((t) => t.label), d.panels.map((p) => p.title)];
  assert.deepEqual(titles(board(as('owner'))), ['companyMargin', ['회사 수익', '받은 수수료', '딜러 지급액', '처방 금액'], ['딜러별 회사 수익', '제약사별 회사 수익']]);
  assert.deepEqual(titles(board(as('accountant'))), ['payout', ['딜러 지급액', '받은 수수료', '지급 기준 미충족'], ['딜러별 지급액', '제약사별 받은 수수료']]);
  assert.deepEqual(titles(board(as('viewer'))), ['payout', ['딜러 지급액', '지급 대상 딜러'], ['딜러별 지급액', '제약사별 지급액']]);
  assert.deepEqual(titles(board(as('dealer', 'd-x2'))), ['payout', ['받을 금액', '처방 금액', '지급 기준 미충족'], ['제약사별 받을 금액', '제약사별 처방 금액']]);
});

test('대시보드 API: 손으로 계산한 금액과 같다', () => {
  const owner = board(as('owner'));
  assert.deepEqual(owner.tiles.map((t) => t.text), ['136,681원', '450,001원', '313,320원', '1,500,004원']);
  assert.deepEqual(owner.panels, [
    { by: 'dealer', key: 'companyMargin', title: '딜러별 회사 수익', total: 136_681, bars: [{ label: '홍길동', amount: 90_000 }, { label: '임꺽정', amount: 46_681 }] },
    { by: 'pharma', key: 'companyMargin', title: '제약사별 회사 수익', total: 136_681, bars: [{ label: '알파제약', amount: 136_681 }, { label: '베타약품', amount: 0 }] },
  ]);
  assert.deepEqual(board(as('accountant')).tiles.map((t) => t.text), ['313,320원', '450,001원', '1건']);
  assert.deepEqual(board(as('viewer')).tiles.map((t) => t.text), ['313,320원', '2명']);
  assert.deepEqual(board(as('dealer', 'd-x2')).tiles.map((t) => t.text), ['133,320원', '400,003원', '0건']);
});

test('대시보드 API: 줄은 내보내지 않고, 숨긴 금액과 칸 이름이 없다', () => {
  const hidden: Record<string, string[]> = {
    accountant: ['136681', '136,681', '1,500,004', '회사 수익', '처방 금액', '딜러 수수료율'],
    viewer: ['450001', '450,001', '136681', '136,681', '1,500,004', '회사 수익', '받은 수수료', '지급 기준', '처방 금액'],
    dealer: ['홍길동', '하늘의원', '베타약품', '313,320', '180000', '180,000', '450,001', '회사 수익', '받은 수수료', '딜러 지급액'],
  };
  for (const [role, headers] of ROLES)
    for (const data of [smallData(), confirmMonth(smallData(), MONTH, new Date('2026-12-01T00:00:00Z'))]) {
      const body = getDashboard({ month: MONTH, headers }, () => data).body;
      assert.deepEqual(Object.keys(JSON.parse(body)).filter((k) => k !== 'confirmedAt'), ['month', 'status', 'role', 'count', 'focus', 'tiles', 'panels', 'notice']);
      for (const secret of hidden[role] ?? []) assert.ok(!body.includes(secret), `${role}: ${secret}`);
    }
});

test('대시보드 API: 막대의 합은 정산 API 의 합계와 같고, 큰 금액부터 나온다', () => {
  for (const [, headers] of ROLES)
    for (const { key, total, bars } of board(headers).panels) {
      assert.equal(bars.reduce((sum, b) => sum + b.amount, 0), total);
      assert.equal(total, list(headers).totals[key]);
      assert.deepEqual(bars.map((b) => b.amount), bars.map((b) => b.amount).toSorted((a, b) => b - a));
    }
});

test('대시보드 API: 알림은 그 역할의 금액만 담는다', () => {
  const notice = (headers: Who) => {
    const { amounts, missed } = board(headers).notice;
    return [amounts.map((a) => `${a.label} ${a.text}`), missed];
  };
  assert.deepEqual(notice(as('owner')), [['받은 수수료 450,001원', '딜러 지급액 313,320원', '회사 수익 136,681원'], 1]);
  assert.deepEqual(notice(as('accountant')), [['받은 수수료 450,001원', '딜러 지급액 313,320원'], 1]);
  // 보기 전용은 지급 기준을 못 본다. 모르는 건수를 0 이라고 말하지 않고 칸을 뺀다
  assert.deepEqual(notice(as('viewer')), [['딜러 지급액 313,320원'], undefined]);
  assert.deepEqual(ROLES.map(([role, headers]) => [role, 'missed' in board(headers).notice]), [['owner', true], ['accountant', true], ['viewer', false], ['dealer', true]]);
  assert.deepEqual(notice(as('dealer', 'd-x2')), [['받을 금액 133,320원'], 0]);
});

test('대시보드 API: 정산이 없는 달은 0원과 빈 막대로 답한다', () => {
  const empty = board(as('owner'), { ...smallData(), prescriptions: [] });
  assert.deepEqual([empty.count, empty.tiles[0]?.text, empty.panels.map((p) => p.bars)], [0, '0원', [[], []]]);
});

test('이름이 같은 딜러도 ID 로 나눠 센다', () => {
  const data = smallData();
  for (const d of data.dealers) d.name = '김철수';
  assert.deepEqual(board(as('viewer'), data).panels[0]?.bars, [{ label: '김철수', amount: 180_000 }, { label: '김철수', amount: 133_320 }]);
});

test('대시보드 API: 로그인하지 않으면 거절하고, 계정마다 자기 것만 받는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal((await live(null)).status, 401);
  for (const { id, role, dealerId } of ACCOUNTS) {
    const res = await live(id);
    const body: Dashboard = await res.json();
    assert.deepEqual([res.status, body.role, res.headers.get('x-viewer')], [200, role, dealerId ? `dealer/${dealerId}` : role], id);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const mine = await (await live('dealer2')).text();
  for (const query of ['?dealer=d-01', '?role=owner', '?format=csv']) assert.equal(await (await live('dealer2', MONTH, query)).text(), mine);
  for (const month of ['2026-13', '__proto__', '']) assert.equal((await live('owner', month)).status, 400);
});

test('대시보드 API: 요청 헤더로 역할이나 딜러를 속여도 로그인한 계정의 것만 준다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const mine = await (await live('dealer2')).text();
  assert.equal(JSON.parse(mine).role, 'dealer');
  for (const fake of [{ 'x-role': 'owner' }, { 'x-dealer-id': 'd-01' }, { 'x-role': 'dealer', 'x-dealer-id': 'd-01' }] as Record<string, string>[]) {
    const res = await live('dealer2', MONTH, '', fake);
    assert.deepEqual([res.status, res.headers.get('x-viewer')], [200, 'dealer/d-02'], JSON.stringify(fake));
    assert.equal(await res.text(), mine);
    assert.equal((await live(null, MONTH, '', fake)).status, 401);
  }
});

test('합계 상세: 그 역할의 합계 칸만 쓰고, 가장 중요한 금액으로 끝난다', () => {
  const steps = (headers: Who) => list(headers).total.steps.map((s) => [s.label, s.result, s.terms.map((x) => `${x.label} ${x.text}`).join(` ${s.op} `)]);
  assert.deepEqual(steps(as('owner')), [
    ['처방 금액', '1,500,004원', ''],
    ['받은 수수료', '450,001원', '지급 기준 충족 2건'],
    ['딜러 지급액', '313,320원', '지급 기준 충족 2건'],
    ['회사 수익', '136,681원', '받은 수수료 450,001원 − 딜러 지급액 313,320원'],
  ]);
  assert.deepEqual(steps(as('accountant')).map((s) => s[0]), ['받은 수수료', '딜러 지급액']);
  // 보기 전용은 지급 기준도 못 보므로 설명에도 나오지 않는다
  assert.deepEqual(steps(as('viewer')), [['딜러 지급액', '313,320원', '']]);
  assert.deepEqual(steps(as('dealer', 'd-x2')).map((s) => s[0]), ['처방 금액', '받을 금액']);
});

test('합계 상세: 한 딜러로 좁히면 딜러별 대신 제약사별로 묶고, 좁힌 줄만 더한다', () => {
  const owner = list(as('owner'), 'd-x2').total;
  assert.deepEqual(owner.panels.map((p) => [p.title, p.total]), [['제약사별 회사 수익', 46_681], ['제약사별 받은 수수료', 180_001]]);
  assert.deepEqual(list(as('viewer'), 'd-x2').total.panels.map((p) => p.title), ['제약사별 지급액']);
});
