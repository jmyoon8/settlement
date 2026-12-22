import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNTS, homeOf } from '../src/lib/accounts.ts';
import { hrefOf, parsePath } from '../src/lib/routes.ts';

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
  assert.equal(at('/owner/dashboard'), '/owner/dashboard/2026-11');
  assert.equal(at('/owner/dashboard/d-10/2026-10'), '/owner/dashboard/2026-10');
  for (const path of ['/dashboard/2026-11', '/owner/2026-11/dashboard', '/owner/dashboard/dashboard']) assert.equal(at(path), null, path);
});

test('로그인하면 내 대시보드부터 열린다', () => {
  const home = (id: string) => homeOf(ACCOUNTS.find((a) => a.id === id) ?? assert.fail(id));
  assert.deepEqual([home('owner'), home('dealer10')], ['/owner/dashboard/2026-11', '/dealer/dashboard/d-10/2026-11']);
});

test('화면 주소: 빠진 조각은 기본값으로 채운다', () => {
  assert.equal(at('/owner'), '/owner/2026-11');
  assert.equal(at('/dealer'), '/dealer/d-01/2026-11');
  assert.equal(at('/dealer/d-03'), '/dealer/d-03/2026-11');
  assert.equal(at('/dealer/2026-10'), '/dealer/d-01/2026-10');
  assert.equal(at('/owner/d-02'), '/owner/2026-11');
});

test('화면 주소: 모르는 역할과 모양이 틀린 달·딜러는 없는 주소다', () => {
  for (const path of ['', '/nobody/2026-11', '/owner/2026-13', '/owner/2026-00', '/owner/abc', '/owner/2026-11/x', '/dealer/d-1/2026-11', '/dealer/d-02/2026-11/x', '/constructor'])
    assert.equal(at(path), null, path);
});
