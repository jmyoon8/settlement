import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { proxy } from '../src/proxy.ts';
import { cookieOf } from './fixtures.ts';

/** 넘겨 보내는 주소. 그대로 지나가면 null */
const open = async (path: string, id?: string, cookie?: string) => {
  const headers: Record<string, string> = id || cookie ? { cookie: cookie ?? (await cookieOf(id!)) } : {};
  const to = (await proxy(new NextRequest(`http://localhost${path}`, { headers }))).headers.get('location');
  return to && new URL(to).pathname;
};

test('로그인하지 않으면 어느 화면이든 로그인으로 보낸다', async () => {
  for (const path of ['/', '/owner/2026-11', '/owner/dashboard/2026-11', '/dealer/d-02/2026-11', '/nope']) assert.equal(await open(path), '/login', path);
  assert.equal(await open('/login'), null);
});

test('로그인하면 자기 화면만 열리고, 남의 주소는 같은 달과 탭의 내 화면으로 간다', async () => {
  // 첫 화면의 달은 DB 를 보는 route 가 정한다
  for (const path of ['/', '/login', '/owner', '/dealer', '/owner/dashboard']) assert.equal(await open(path, 'dealer2'), '/api/home', path);
  assert.equal(await open('/dealer/d-02/2026-10', 'dealer2'), null);
  assert.equal(await open('/owner/d-03/2026-11', 'owner'), '/owner/2026-11');

  assert.equal(await open('/owner/2026-10', 'dealer2'), '/dealer/d-02/2026-10');
  assert.equal(await open('/dealer/dashboard/d-01/2026-10', 'dealer2'), '/dealer/dashboard/d-02/2026-10');
  assert.equal(await open('/dealer/d-02/2026-11', 'viewer'), '/viewer/2026-11');
});

test('처방 담당은 어느 정산 주소로 가도 같은 달의 자기 화면이 열리고, 다른 역할은 처방 화면을 열지 못한다', async () => {
  assert.equal(await open('/login', 'prescriber'), '/api/home');
  // 처방이 없는 달도 연다. 달은 모양만 본다
  for (const path of ['/prescriber/2026-11', '/prescriber/2031-01']) assert.equal(await open(path, 'prescriber'), null, path);
  for (const path of ['/owner/2026-10', '/owner/dashboard/2026-10', '/dealer/d-02/2026-10', '/dealer/dashboard/d-02/2026-10']) assert.equal(await open(path, 'prescriber'), '/prescriber/2026-10', path);
  assert.equal(await open('/prescriber/2026-10', 'owner'), '/owner/2026-10');
  assert.equal(await open('/prescriber/2026-10', 'dealer2'), '/dealer/d-02/2026-10');
  assert.equal(await open('/prescriber/2026-10'), '/login');
});

test('없는 주소는 화면 파일까지 가지 않고 404 화면으로 보낸다', async () => {
  const rewritten = async (path: string) => (await proxy(new NextRequest(`http://localhost${path}`, { headers: { cookie: await cookieOf('owner') } }))).headers.get('x-middleware-rewrite');
  for (const path of ['/owner/2026-13', '/nope/2026-11', '/owner/2026-11/x']) assert.equal(await rewritten(path), 'http://localhost/404', path);
  assert.equal(await rewritten('/owner/2026-11'), null);
});

test('주소를 바꿔 적어도 남의 화면 틀이 열리지 않는다', async () => {
  assert.equal(await open('/%6fwner/2026-11', 'dealer2'), '/dealer/d-02/2026-11');
  assert.equal(await open('/%FF/2026-11', 'dealer2'), null);
});

test('액세스 토큰이 끝났어도 리프레시 토큰이 살아 있으면 로그인 화면으로 보내지 않는다', async () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  assert.equal(await open('/dealer/d-02/2026-10', undefined, await cookieOf('dealer2', 'refresh', ago(6))), null);
  assert.equal(await open('/dealer/d-02/2026-10', undefined, `${await cookieOf('dealer2', 'access', ago(2))}; ${await cookieOf('dealer2', 'refresh', ago(2))}`), null);
  // 남의 화면은 이때도 열리지 않는다
  assert.equal(await open('/owner/2026-10', undefined, await cookieOf('dealer2', 'refresh', ago(6))), '/dealer/d-02/2026-10');
  assert.equal(await open('/dealer/d-02/2026-10', undefined, await cookieOf('dealer2', 'refresh', ago(7))), '/login');
  assert.equal(await open('/dealer/d-02/2026-10', undefined, await cookieOf('dealer2', 'access', ago(1))), '/login');
});

test('딜러 탭: 회사 역할은 자기 역할의 같은 화면이 열리고, 딜러와 처방 담당은 자기 화면으로 간다', async () => {
  for (const path of ['/owner/dealers/2026-11', '/owner/dealers/d-02/2026-11']) {
    assert.equal(await open(path), '/login', path);
    assert.equal(await open(path, 'owner'), null, path);
    // 건네받은 링크로 오면 보던 딜러를 지킨다. 무엇이 보일지는 API 가 정한다
    assert.equal(await open(path, 'viewer'), path.replace('owner', 'viewer'), path);
    assert.equal(await open(path, 'dealer3'), '/dealer/d-03/2026-11', path);
    assert.equal(await open(path, 'prescriber'), '/prescriber/2026-11', path);
  }
  for (const path of ['/owner/dealers', '/owner/dealers/d-02']) assert.equal(await open(path, 'owner'), '/api/home', path);
});
