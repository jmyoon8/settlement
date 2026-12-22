import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNTS, homeOf } from '../src/lib/accounts.ts';
import { hrefOf, lacksMonth, parseDealers, parsePath, parsePlace, pathAfterLogin } from '../src/lib/routes.ts';

const at = (path: string) => {
  const view = parsePath(path.split('/').filter(Boolean));
  return view && hrefOf(view);
};

test('화면 주소: 역할과 달, 딜러는 ID 까지 주소에 있다', () => {
  for (const path of ['/owner/2026-11', '/accountant/2026-10', '/viewer/2026-11', '/dealer/d-02/2026-10']) assert.equal(at(path), path);
  // 회사 화면은 딜러를 필터로 고른다. 딜러가 붙은 예전 주소는 전체로 간다
  assert.equal(at('/owner/d-02/2026-11'), '/owner/2026-11');
});

test('화면 주소: 대시보드는 역할 뒤에 dashboard 가 붙고, 같은 달을 본다', () => {
  for (const path of ['/owner/dashboard/2026-11', '/dealer/dashboard/d-02/2026-11']) {
    assert.equal(at(path), path);
    assert.equal(parsePath(path.split('/').filter(Boolean))?.tab, 'dashboard');
  }

  assert.equal(at('/owner/dashboard/d-10/2026-10'), '/owner/dashboard/2026-10');
  for (const path of ['/dashboard/2026-11', '/owner/2026-11/dashboard', '/owner/dashboard/dashboard']) assert.equal(at(path), null, path);
});

test('로그인하면 그 달의 내 대시보드부터 열린다. 처방 담당은 대시보드가 없다', () => {
  const home = (id: string) => homeOf(ACCOUNTS.find((a) => a.id === id) ?? assert.fail(id), '2027-01');
  assert.deepEqual([home('owner'), home('dealer10'), home('prescriber')], ['/owner/dashboard/2027-01', '/dealer/dashboard/d-10/2027-01', '/prescriber/2027-01']);
});

test('화면 주소: 처방 담당은 달만 있는 주소 하나다', () => {
  assert.equal(at('/prescriber/2026-12'), '/prescriber/2026-12');
  for (const path of ['/prescriber', '/prescriber/dashboard/2026-12', '/prescriber/d-01/2026-12', '/prescriber/2026-13', '/prescriber/2026-12/x']) assert.equal(at(path), null, path);
});

test('화면 주소: 빠진 딜러는 기본값으로 채운다. 달이 빠진 주소는 따로 알아본다', () => {
  assert.equal(at('/dealer/2026-10'), '/dealer/d-01/2026-10');
  for (const path of ['/owner', '/dealer', '/dealer/d-03', '/owner/d-02', '/owner/dashboard', '/dealer/dashboard/d-02', '/prescriber']) {
    assert.equal(at(path), null, path);
    assert.ok(lacksMonth(path.split('/').filter(Boolean)), path);
  }
  for (const path of ['', '/owner/2026-11', '/owner/2026-13', '/nobody', '/owner/x', '/prescriber/dashboard', '/login']) assert.ok(!lacksMonth(path.split('/').filter(Boolean)), path);
});

test('화면 주소: 모르는 역할과 모양이 틀린 달·딜러는 없는 주소다', () => {
  for (const path of ['', '/nobody/2026-11', '/owner/2026-13', '/owner/2026-00', '/owner/abc', '/owner/2026-11/x', '/dealer/d-1/2026-11', '/dealer/d-02/2026-11/x', '/constructor'])
    assert.equal(at(path), null, path);
});

test('딜러 탭의 주소: 회사 역할만 있고, 목록과 한 딜러의 상세로 나뉜다', () => {
  const read = (path: string) => path.split('/').filter(Boolean);
  for (const role of ['owner', 'accountant', 'viewer']) {
    assert.deepEqual(parseDealers(read(`/${role}/dealers/2026-11`)), { role, dealerId: '', month: '2026-11', tab: 'dealers' });
    assert.deepEqual(parseDealers(read(`/${role}/dealers/d-02/2026-11`)), { role, dealerId: 'd-02', month: '2026-11', tab: 'dealers' });
    for (const path of [`/${role}/dealers/2026-11`, `/${role}/dealers/d-02/2026-11`]) assert.equal(hrefOf(parsePlace(read(path))!), path);
    for (const path of [`/${role}/dealers`, `/${role}/dealers/d-02`]) assert.ok(lacksMonth(read(path)), path);
  }
  for (const path of ['/dealer/dealers/2026-11', '/dealer/dealers/d-02/2026-11', '/prescriber/dealers/2026-11', '/owner/dealers/2026-13', '/owner/dealers/2026-11/d-02', '/owner/dealers/d-2/2026-11', '/owner/dealers/d-02/2026-11/x', '/dealers/2026-11', '/owner/dealers/dashboard/2026-11']) {
    assert.equal(parsePlace(read(path)), null, path);
    assert.ok(!lacksMonth(read(path)), path);
  }
  // 있던 주소는 그대로 읽고, 딜러 탭으로 읽지 않는다
  for (const path of ['/owner/2026-11', '/owner/dashboard/2026-11', '/dealer/d-02/2026-11', '/prescriber/2026-11']) {
    assert.equal(parseDealers(read(path)), null, path);
    assert.deepEqual(parsePlace(read(path)), parsePath(read(path)), path);
  }
  // 딜러 탭이 없는 역할로 바꾸면 그 역할의 정산 내역이 된다
  assert.equal(hrefOf({ role: 'dealer', dealerId: 'd-02', month: '2026-11', tab: 'dealers' }), '/dealer/d-02/2026-11');
  assert.equal(hrefOf({ role: 'prescriber', dealerId: 'd-02', month: '2026-11', tab: 'dealers' }), '/prescriber/2026-11');
  assert.equal(pathAfterLogin('?to=/owner/dealers/d-02/2026-11'), '/owner/dealers/d-02/2026-11');
});
