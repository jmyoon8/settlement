import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server.js';
import { readList, writeList } from '../src/lib/list-query.ts';
import { pathAfterLogin } from '../src/lib/routes.ts';
import { proxy } from '../src/proxy.ts';
import { cookieOf } from './fixtures.ts';

test('목록 조건: 주소에 쓴 것을 그대로 다시 읽는다', () => {
  const list = { q: '이영희 한빛&=?', sort: [{ key: 'payout', desc: true }, { key: 'dealerName', desc: false }], filter: { dealers: ['d-01', 'd-02'], pharmas: ['한빛제약'], met: 'no' as const } };
  assert.deepEqual(readList(writeList(list)), list);
  assert.equal(writeList({ ...list, q: '이영희' }), `dealer=d-01&dealer=d-02&pharma=${encodeURIComponent('한빛제약')}&met=no&q=${encodeURIComponent('이영희')}&sort=-payout&sort=dealerName`);
  assert.equal(writeList(readList('')), '');
});

test('목록 조건: 사람이 고쳐 적은 주소도 안전하게 읽는다', () => {
  assert.deepEqual(readList('met=maybe&sort=&sort=-&sort=a%20b&sort=payout&sort=-payout&dealer=&dealer=d-01&dealer=d-01&x=1&q=%20%20'), {
    q: '',
    sort: [{ key: 'payout', desc: false }],
    filter: { dealers: ['d-01'], pharmas: [], met: '' },
  });
  assert.equal(readList(`q=${'가'.repeat(5000)}`).q.length, 50);
});

const visit = async (path: string, id?: string) => {
  const to = (await proxy(new NextRequest(`http://localhost${path}`, { headers: id ? { cookie: await cookieOf(id) } : {} }))).headers.get('location');
  return to && to.replace('http://localhost', '');
};

test('공유받은 주소: 로그인하지 않았으면 로그인한 뒤 그 주소로 간다', async () => {
  const shared = '/owner/2026-11?dealer=d-02&met=no';
  const login = (await visit(shared)) ?? assert.fail();
  assert.ok(login.startsWith('/login?to='));
  assert.equal(pathAfterLogin(login.slice('/login'.length)), shared);
  assert.equal(await visit('/'), '/login');
  assert.equal(await visit('/nope'), '/login');
});

test('공유받은 주소: 다른 역할이 열면 조건을 지닌 채 자기 화면으로 간다', async () => {
  assert.equal(await visit('/owner/2026-11?dealer=d-02&met=no', 'accountant'), '/accountant/2026-11?dealer=d-02&met=no');
  assert.equal(await visit('/owner/2026-11?met=no', 'owner'), null);
  assert.equal(await visit('/login?to=%2Fviewer%2F2026-11', 'owner'), '/owner/dashboard/2026-11');
});

test('로그인 뒤 돌아갈 주소: 우리 화면이 아니면 버린다', async () => {
  for (const to of ['https://evil.example/owner/2026-11', '//evil.example/owner/2026-11', '/\\evil.example', 'javascript:alert(1)', '/login', '/api/session', '', '/owner/2026-13'])
    assert.equal(pathAfterLogin(`?to=${encodeURIComponent(to)}`), null, to);
  assert.equal(pathAfterLogin(''), null);
});
