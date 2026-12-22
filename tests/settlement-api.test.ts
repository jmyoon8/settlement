import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { login, logout, myName } from '../src/lib/session-api.ts';
import { api } from '../src/lib/api.ts';
import { requestDealer, requestDealers } from '../src/lib/dealers-api.ts';
import { addPrescription, addPrescriptions, editPrescription, newRequestId, requestPrescriptions } from '../src/lib/prescription-api.ts';
import { confirmSettlement, downloadSettlement, requestDashboard, requestMonths, requestSettlement } from '../src/lib/settlement-api.ts';
import { dayText, monthText } from '../src/views/format.ts';

const month = '2026-11';
const owner = { role: 'owner', dealerId: '', month } as const;

/** 네트워크 자리에 답을 끼운다. null 이면 연결이 끊긴 것이다 */
type Answer = { status?: number; viewer?: string; body?: unknown } | null;
function wire(t: TestContext, answer: (url: string) => Answer | Promise<Answer>) {
  const sent: InternalAxiosRequestConfig[] = [];
  const before = api.defaults.adapter!;
  t.after(() => {
    api.defaults.adapter = before;
  });
  api.defaults.adapter = async (config) => {
    // 끝없이 묻는 잘못이면 시험이 멈춰 서지 않고 실패하게 한다
    if (sent.push(config) > 100) assert.fail('요청이 끝나지 않습니다');
    const a = await answer(config.url ?? '');
    if (!a) throw new TypeError('network');
    const { status = 200, viewer, body = {} } = a;
    const data = config.responseType === 'blob' ? new Blob([typeof body === 'string' ? body : JSON.stringify(body)]) : body;
    return { data, status, statusText: '', headers: new AxiosHeaders(viewer ? { 'x-viewer': viewer } : {}), config };
  };
  return sent;
}

/** 브라우저 자리. 옮겨 간 주소를 모은다 */
function browser(t: TestContext) {
  const went: string[] = [];
  const kept = new Map<string, string>();
  t.after(() => Reflect.deleteProperty(globalThis, 'window'));
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { assign: (to: string) => went.push(to) }, sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) } },
  });
  return went;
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
  const went = browser(t);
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

const REFRESH = '/api/session/refresh';
const urls = (sent: InternalAxiosRequestConfig[]) => sent.map((c) => c.url);

test('갱신: 401 이면 한 번 갱신하고 같은 요청을 한 번만 다시 보낸다. 엑셀과 이름도 같다', async (t) => {
  const went = browser(t);
  for (const [ask, url] of [[() => requestSettlement(owner), '/api/settlements/2026-11?format=json'], [() => requestDashboard(owner), '/api/dashboard/2026-11'], [() => downloadSettlement(owner), '/api/settlements/2026-11?format=csv'], [() => myName('owner', new AbortController().signal), '/api/session']] as const) {
    let fresh = false;
    const sent = wire(t, (to) => {
      if (to === REFRESH) fresh = true;
      return to === REFRESH ? { status: 204 } : fresh ? { viewer: 'owner', body: { name: '대표' } } : { status: 401 };
    });
    assert.ok(await ask());
    assert.deepEqual(urls(sent), [url, REFRESH, url]);
    assert.equal(sent[1]?.method, 'post');
  }
  assert.deepEqual(went, []);
});

test('갱신: 여러 요청이 함께 401 을 받아도 갱신은 한 번이다. 갱신이 끝난 뒤 늦게 401 을 받은 요청은 다시 보내기만 한다', async (t) => {
  let fresh = false;
  let late = () => {};
  const held = new Promise<void>((done) => (late = done));
  const sent = wire(t, async (to) => {
    if (to === REFRESH) {
      await new Promise((done) => setTimeout(done, 5));
      fresh = true;
      return { status: 204 };
    }
    if (fresh) return { viewer: 'owner' };
    if (to.startsWith('/api/dashboard')) await held;
    return { status: 401 };
  });
  const slow = requestDashboard(owner);
  await Promise.all([requestSettlement(owner), downloadSettlement(owner), requestSettlement(owner)]);
  late();
  await slow;
  assert.equal(urls(sent).filter((u) => u === REFRESH).length, 1);
  assert.equal(sent.length, 9);
});

test('갱신: 새로 받아도 또 401 이면 더 갱신하지 않고 로그인 화면으로 한 번만 간다(무한 반복 방지)', async (t) => {
  const went = browser(t);
  const sent = wire(t, (to) => (to === REFRESH ? { status: 204 } : { status: 401 }));
  await assert.rejects(requestSettlement(owner));
  assert.deepEqual([urls(sent).length, went], [3, ['/login']]);
  for (let i = 0; i < 5; i++) await assert.rejects(requestSettlement(owner));
  assert.deepEqual([sent.length, went], [18, ['/login']]);
});

test('갱신: 로그인이 끝났으면 다시 묻지 않고 로그인 화면으로 간다', async (t) => {
  const went = browser(t);
  const sent = wire(t, () => ({ status: 401 }));
  await assert.rejects(requestSettlement(owner));
  assert.deepEqual([urls(sent), went], [['/api/settlements/2026-11?format=json', REFRESH], ['/login']]);
});

test('갱신: 서버가 잠깐 안 되면 로그인 화면으로 보내지 않고 오류를 보인다', async (t) => {
  const went = browser(t);
  for (const [answer, message] of [[{ status: 503, body: { error: { message: '잠시 뒤에' } } }, '잠시 뒤에'], [null, '']] as [Answer, string][]) {
    const sent = wire(t, (to) => (to === REFRESH ? answer : { status: 401 }));
    await assert.rejects(requestSettlement(owner), (e: Error) => e.message === message);
    assert.equal(sent.length, 2);
  }
  assert.deepEqual(went, []);
});

test('갱신: 그사이 계정이 바뀌었으면 새 계정의 값을 옛 화면에 주지 않는다', async (t) => {
  const went = browser(t);
  let fresh = false;
  wire(t, (to) => {
    if (to === REFRESH) fresh = true;
    return to === REFRESH ? { status: 204 } : fresh ? { viewer: 'owner', body: { rows: [] } } : { status: 401 };
  });
  await assert.rejects(requestSettlement({ role: 'dealer', dealerId: 'd-02', month }));
  assert.deepEqual(went, ['/login']);
  fresh = false;
  assert.equal(await myName('dealer/d-02', new AbortController().signal), null);
});

test('갱신: 로그인과 로그아웃 요청은 갱신하지 않는다', async (t) => {
  const sent = wire(t, () => ({ status: 401 }));
  await login('owner', 'x');
  await logout();
  assert.deepEqual(urls(sent), ['/api/session', '/api/session']);
});

test('날짜: 확정한 날은 어느 나라 컴퓨터에서나 한국 날짜다', () => {
  assert.deepEqual([dayText('2026-12-13T14:59:59.999Z'), dayText('2026-12-13T15:00:00.000Z'), dayText('2026-12-31T15:00:00Z')], ['12월 13일', '12월 14일', '1월 1일']);
  assert.deepEqual([monthText('2026-11'), monthText('2026-01')], ['2026년 11월', '2026년 1월']);
});

const entryView = { role: 'prescriber', dealerId: '', month: '2026-12' } as const;
const input = { dealerId: 'd-01', pharmaId: 'ph-nuri', hospital: '하늘의원', amount: 10, verified: true };
const sentAs = (c: InternalAxiosRequestConfig | undefined) => [c?.method, c?.url, c?.data && JSON.parse(String(c.data)), c?.headers.get('content-type')];

test('쓰기 요청: 정한 주소로 JSON 을 보내고, 입력 칸이 아닌 것은 보내지 않는다', async (t) => {
  const saved = { ...input, id: 'x/1', version: 1 };
  const sent = wire(t, (url) => (url.includes('/confirm') ? { viewer: 'owner', body: { month, status: 'confirmed' } } : { status: url.endsWith('12') ? 201 : 200, viewer: 'prescriber', body: { prescription: saved } }));
  assert.deepEqual(await addPrescription(entryView, saved, 'key'), saved);
  assert.deepEqual(await editPrescription(entryView, 'x/1', saved, 1), saved);
  assert.deepEqual(await confirmSettlement(owner, 'seen'), { month, status: 'confirmed' });
  assert.deepEqual(sent.map(sentAs), [
    ['post', '/api/prescriptions/2026-12', { ...input, requestId: 'key' }, 'application/json'],
    ['put', '/api/prescriptions/2026-12/x%2F1', { ...input, version: 1 }, 'application/json'],
    ['post', '/api/settlements/2026-11/confirm', { version: 'seen' }, 'application/json'],
  ]);
});

test('쓰기 요청: 여러 줄은 한 번에 보내고 줄마다의 답을 그대로 돌려준다. 같은 처방이 또 있으면 하나씩 넣기의 답에도 표시한다', async (t) => {
  const saved = { ...input, id: 'x', version: 1 };
  const results = [{ prescription: saved, duplicate: true }, { error: { code: 'pair_invalid', message: '정해진 문장' } }];
  const sent = wire(t, (url) => ({ viewer: 'prescriber', ...(url.endsWith('/bulk') ? { status: 200, body: { results } } : { status: 201, body: { prescription: saved, duplicate: true } }) }));
  assert.deepEqual(await addPrescriptions(entryView, [{ ...saved, requestId: 'a' }, { ...input, requestId: 'b' }]), results);
  assert.deepEqual(await addPrescription(entryView, input, 'key'), { ...saved, duplicate: true });
  assert.deepEqual(sentAs(sent[0]), ['post', '/api/prescriptions/2026-12/bulk', { items: [{ ...input, requestId: 'a' }, { ...input, requestId: 'b' }] }, 'application/json']);
});

test('쓰기 요청: 401 이면 한 번만 갱신하고 같은 본문을 한 번만 다시 보낸다. 끊기면 스스로 다시 보내지 않는다', async (t) => {
  let fresh = false;
  const sent = wire(t, (to) => {
    if (to === REFRESH) fresh = true;
    return to === REFRESH ? { status: 204 } : fresh ? { status: 201, viewer: 'prescriber', body: { prescription: { id: 'x' } } } : { status: 401 };
  });
  await addPrescription(entryView, input, 'key');
  assert.deepEqual(urls(sent), ['/api/prescriptions/2026-12', REFRESH, '/api/prescriptions/2026-12']);
  assert.deepEqual(sentAs(sent[2]), sentAs(sent[0]));
  const cut = wire(t, () => null);
  await assert.rejects(addPrescription(entryView, input, 'key'), { name: 'ApiError', code: '', message: '' });
  assert.equal(cut.length, 1);
});

test('쓰기 요청: 거절하면 API 의 코드와 문장을 담아 던진다', async (t) => {
  wire(t, () => ({ status: 409, body: { error: { code: 'prescription_changed', message: '정해진 문장' } } }));
  await assert.rejects(editPrescription(entryView, 'x', input, 1), { name: 'ApiError', code: 'prescription_changed', message: '정해진 문장' });
});

test('달 목록과 처방 목록 요청: 지금 계정의 답만 쓴다', async (t) => {
  let viewer = 'prescriber';
  const sent = wire(t, () => ({ viewer, body: { months: [{ month, status: 'draft' }] } }));
  assert.deepEqual(await requestMonths(entryView), [{ month, status: 'draft' }]);
  await requestPrescriptions(entryView);
  assert.deepEqual(urls(sent), ['/api/months', '/api/prescriptions/2026-12']);
  viewer = 'owner';
  await assert.rejects(requestMonths(entryView));
});

test('요청 번호: 부를 때마다 다른 UUID 다', () => {
  const ids = Array.from({ length: 50 }, newRequestId);
  assert.equal(new Set(ids).size, 50);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('딜러 API 의 요청: 달과 딜러를 주소에 싣고, 역할은 보내지 않는다', async (t) => {
  const sent = wire(t, () => ({ viewer: 'viewer', body: { month } }));
  const view = { role: 'viewer', dealerId: 'd-02', month, tab: 'dealers' } as const;
  await requestDealers(view);
  await requestDealer(view);
  assert.deepEqual(sent.map((c) => c.url), ['/api/dealers/2026-11', '/api/dealers/2026-11/d-02']);
  assert.ok(sent.every((c) => !JSON.stringify(c.headers).includes('role')));
});
