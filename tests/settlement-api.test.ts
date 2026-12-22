import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { login, logout, myName } from '../src/lib/session-api.ts';
import { api } from '../src/lib/api.ts';
import { downloadSettlement, requestDashboard, requestSettlement } from '../src/lib/settlement-api.ts';
import { dayText, monthText } from '../src/views/format.ts';

const month = '2026-11';
const owner = { role: 'owner', dealerId: '', month } as const;

/** 네트워크 자리에 답을 끼운다. null 이면 연결이 끊긴 것이다 */
type Answer = { status?: number; viewer?: string; body?: unknown } | null;
function wire(t: TestContext, answer: () => Answer) {
  const sent: InternalAxiosRequestConfig[] = [];
  const before = api.defaults.adapter!;
  t.after(() => {
    api.defaults.adapter = before;
  });
  api.defaults.adapter = async (config) => {
    sent.push(config);
    const a = answer();
    if (!a) throw new TypeError('network');
    const { status = 200, viewer, body = {} } = a;
    const data = config.responseType === 'blob' ? new Blob([typeof body === 'string' ? body : JSON.stringify(body)]) : body;
    return { data, status, statusText: '', headers: new AxiosHeaders(viewer ? { 'x-viewer': viewer } : {}), config };
  };
  return sent;
}

test('화면의 요청: 역할은 보내지 않고, 좁히는 딜러만 조건으로 보낸다', async (t) => {
  let viewer = 'owner';
  const sent = wire(t, () => ({ viewer }));
  await requestSettlement(owner);
  await downloadSettlement({ ...owner, filter: 'dealer=d-02' });
  await requestDashboard(owner);
  viewer = 'dealer/d-02';
  await requestSettlement({ role: 'dealer', dealerId: 'd-02', month });
  assert.deepEqual(sent.map((c) => c.url), ['/api/settlements/2026-11?format=json', '/api/settlements/2026-11?format=csv&dealer=d-02', '/api/dashboard/2026-11', '/api/settlements/2026-11?format=json']);
  for (const { headers } of sent) assert.ok(!JSON.stringify(headers).includes('x-role'));
});

test('화면의 요청: 실패하면 API 가 준 문장을, 없으면 빈 글자를 던진다. CSV 도 같다', async (t) => {
  const error = { error: { message: '정해진 문장' } };
  let answer: Answer = null;
  wire(t, () => answer);
  for (const [next, message] of [[{ status: 500, body: error }, '정해진 문장'], [{ status: 502, body: '<html>' }, ''], [{ status: 500, body: { error: { message: 1 } } }, ''], [null, ''], [{ viewer: 'owner', body: '' }, '']] as [Answer, string][]) {
    answer = next;
    await assert.rejects(requestSettlement(owner), (e: Error) => e.message === message);
    if (next?.status) await assert.rejects(downloadSettlement(owner), (e: Error) => e.message === message);
  }
});

test('화면의 요청: 떠난 화면의 요청은 끊긴다', async (t) => {
  wire(t, () => ({ viewer: 'owner' }));
  await assert.rejects(requestSettlement(owner, AbortSignal.abort()));
});

test('화면의 요청: CSV 는 한 바이트도 바뀌지 않는다(엑셀용 첫 글자 포함)', async (t) => {
  wire(t, () => ({ viewer: 'owner', body: '\uFEFF딜러,금액\r\n' }));
  const bytes = new Uint8Array(await (await downloadSettlement(owner)).arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
});

test('화면의 요청: 다른 탭에서 계정이 바뀌었으면 그 계정의 값을 옛 화면에 주지 않는다', async (t) => {
  let viewer: string | undefined;
  wire(t, () => ({ ...(viewer && { viewer }) }));
  const view = { role: 'dealer', dealerId: 'd-01', month } as const;
  for (viewer of ['owner', 'dealer/d-02', undefined]) for (const ask of [requestSettlement, downloadSettlement, requestDashboard]) await assert.rejects(ask(view));
});

test('화면의 요청: 로그인 화면으로는 한 번만 보내고, 누구의 값인지 모르는 답에는 오류만 보인다(무한 새로 고침 방지)', async (t) => {
  const went: string[] = [];
  const kept = new Map<string, string>();
  t.after(() => Reflect.deleteProperty(globalThis, 'window'));
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { assign: (to: string) => went.push(to) }, sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) } },
  });
  let answer: Answer = {};
  wire(t, () => answer);
  const ask = () => requestSettlement(owner);

  await assert.rejects(ask());
  assert.deepEqual(went, []);

  answer = { status: 401 };
  for (let i = 0; i < 5; i++) await assert.rejects(ask());
  assert.deepEqual(went, ['/login']);

  answer = { viewer: 'owner' };
  await ask();
  answer = { viewer: 'viewer' };
  await assert.rejects(ask());
  assert.deepEqual(went, ['/login', '/login']);
});

test('로그인 요청: 성공하면 열 주소를, 실패하면 문장을 준다. 로그아웃은 끊겨도 던지지 않는다', async (t) => {
  let answer: Answer = { body: { home: '/owner/dashboard/2026-11' } };
  const sent = wire(t, () => answer);
  assert.deepEqual(await login('owner', 'pw'), { home: '/owner/dashboard/2026-11' });
  assert.deepEqual(JSON.parse(String(sent[0]?.data)), { id: 'owner', password: 'pw' });
  answer = { status: 401, body: { error: { message: '정해진 문장' } } };
  assert.deepEqual(await login('owner', 'x'), { error: '정해진 문장' });
  answer = { body: {} };
  assert.deepEqual(await login('owner', 'x'), { error: '' });
  answer = null;
  assert.deepEqual(await login('owner', 'x'), { error: '' });
  assert.equal(await logout(), null);
});

test('내 이름 요청: 지금 계정의 이름만 쓰고, 그사이 계정이 바뀌었거나 끊겼으면 쓰지 않는다', async (t) => {
  let answer: Answer = { viewer: 'dealer/d-02', body: { name: '이영희' } };
  wire(t, () => answer);
  const ask = () => myName('dealer/d-02', new AbortController().signal);
  assert.equal(await ask(), '이영희');
  for (const other of [{ viewer: 'dealer/d-03', body: { name: '박정호' } }, { status: 401, viewer: 'dealer/d-02', body: { name: '이영희' } }, { viewer: 'dealer/d-02', body: {} }, { body: { name: '이영희' } }, null] satisfies Answer[]) {
    answer = other;
    assert.equal(await ask(), null);
  }
});

test('날짜: 확정한 날은 어느 나라 컴퓨터에서나 한국 날짜다', () => {
  assert.deepEqual([dayText('2026-12-13T14:59:59.999Z'), dayText('2026-12-13T15:00:00.000Z'), dayText('2026-12-31T15:00:00Z')], ['12월 13일', '12월 14일', '1월 1일']);
  assert.deepEqual([monthText('2026-11'), monthText('2026-01')], ['2026년 11월', '2026년 1월']);
});
