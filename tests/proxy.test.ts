import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { proxy } from '../src/proxy.ts';
import { issueToken } from '../src/server/session.ts';

/** 넘겨 보내는 주소. 그대로 지나가면 null */
const open = (path: string, id?: string) => {
  const headers: Record<string, string> = id ? { cookie: `settlement_session=${issueToken(id)}` } : {};
  const to = proxy(new NextRequest(`http://localhost${path}`, { headers })).headers.get('location');
  return to && new URL(to).pathname;
};

test('로그인하지 않으면 어느 화면이든 로그인으로 보낸다', () => {
  for (const path of ['/', '/owner/2026-11', '/owner/dashboard/2026-11', '/dealer/d-02/2026-11', '/nope']) assert.equal(open(path), '/login', path);
  assert.equal(open('/login'), null);
});

test('로그인하면 자기 화면만 열리고, 남의 주소는 같은 달과 탭의 내 화면으로 간다', () => {
  assert.equal(open('/login', 'dealer2'), '/dealer/dashboard/d-02/2026-11');
  assert.equal(open('/dealer/d-02/2026-10', 'dealer2'), null);
  assert.equal(open('/owner/d-03/2026-11', 'owner'), '/owner/2026-11');
  assert.equal(open('/owner', 'owner'), '/owner/2026-11');
  assert.equal(open('/owner/2026-10', 'dealer2'), '/dealer/d-02/2026-10');
  assert.equal(open('/dealer/dashboard/d-01/2026-10', 'dealer2'), '/dealer/dashboard/d-02/2026-10');
  assert.equal(open('/dealer/d-02/2026-11', 'viewer'), '/viewer/2026-11');
});

test('없는 주소는 화면 파일까지 가지 않고 404 화면으로 보낸다', () => {
  const rewritten = (path: string) => proxy(new NextRequest(`http://localhost${path}`, { headers: { cookie: `settlement_session=${issueToken('owner')}` } })).headers.get('x-middleware-rewrite');
  for (const path of ['/owner/2026-13', '/nope/2026-11', '/owner/2026-11/x']) assert.equal(rewritten(path), 'http://localhost/404', path);
  assert.equal(rewritten('/owner/2026-11'), null);
});

test('주소를 바꿔 적어도 남의 화면 틀이 열리지 않는다', () => {
  assert.equal(open('/%6fwner/2026-11', 'dealer2'), '/dealer/d-02/2026-11');
  assert.equal(open('/%FF/2026-11', 'dealer2'), null);
});
