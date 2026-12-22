import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { beforeEach, mock, test, type TestContext } from 'node:test';
import type { Pool } from 'pg';
import { GET as DASHBOARD } from '../src/app/api/dashboard/[month]/route.ts';
import { GET as HOME } from '../src/app/api/home/route.ts';
import { GET as MONTHS } from '../src/app/api/months/route.ts';
import { PUT } from '../src/app/api/prescriptions/[month]/[id]/route.ts';
import { POST as BULK } from '../src/app/api/prescriptions/[month]/bulk/route.ts';
import { GET as LIST, POST } from '../src/app/api/prescriptions/[month]/route.ts';
import { GET as ME, POST as LOGIN } from '../src/app/api/session/route.ts';
import { POST as CONFIRM } from '../src/app/api/settlements/[month]/confirm/route.ts';
import { GET as SETTLEMENT } from '../src/app/api/settlements/[month]/route.ts';
import { AppError, ERRORS, type ErrorCode } from '../src/domain/errors.ts';
import { ACCOUNTS } from '../src/lib/accounts.ts';
import { appPool, transaction, WRITE } from '../src/server/db.ts';
import { addPrescriptions, savePrescription } from '../src/server/prescriptions.ts';
import { confirm, listMonths, loadMonth, monthVersion } from '../src/server/store.ts';
import { loginCookie, openDb, seededApp } from './db.ts';
import { MONTH, rx, smallData } from './fixtures.ts';

// 오늘을 정해 둔다. 처방은 이번 달까지만 넣을 수 있다
mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T03:00:00Z') });
seededApp();

const DEC = '2026-12';
const quiet = (t: TestContext) => t.mock.method(console, 'error', () => {});
type Extra = { headers?: Record<string, string>; raw?: string };
const request = async (id: string | null, method: string, path: string, body?: unknown, { headers = {}, raw }: Extra = {}) =>
  new Request(`http://localhost${path}`, {
    method,
    headers: { ...(id && { cookie: await loginCookie(id) }), ...(method !== 'GET' && { 'content-type': 'application/json' }), ...headers },
    ...(method !== 'GET' && { body: raw ?? JSON.stringify(body) }),
  });
const at = <T extends object>(params: T) => ({ params: Promise.resolve(params) });

const months = async (id: string | null) => MONTHS(await request(id, 'GET', '/api/months'));
const list = async (id: string | null, month = DEC) => LIST(await request(id, 'GET', `/api/prescriptions/${month}`), at({ month }));
const post = async (id: string | null, body: unknown, month = DEC, extra?: Extra) => POST(await request(id, 'POST', `/api/prescriptions/${month}`, body, extra), at({ month }));
const bulk = async (id: string | null, body: unknown, month = DEC, extra?: Extra) => BULK(await request(id, 'POST', `/api/prescriptions/${month}/bulk`, body, extra), at({ month }));
const put = async (id: string | null, rxId: string, body: unknown, month = DEC, extra?: Extra) => PUT(await request(id, 'PUT', `/api/prescriptions/${month}/x`, body, extra), at({ month, id: rxId }));
const confirming = async (id: string | null, body: unknown, month = DEC, extra?: Extra) => CONFIRM(await request(id, 'POST', `/api/settlements/${month}/confirm`, body, extra), at({ month }));
const settlement = async (id: string | null, month = DEC, query = '') => SETTLEMENT(await request(id, 'GET', `/api/settlements/${month}${query}`), at({ month }));
const dashboard = async (id: string | null, month = DEC) => DASHBOARD(await request(id, 'GET', `/api/dashboard/${month}`), at({ month }));

const fields = (over: object = {}) => ({ dealerId: 'd-01', pharmaId: 'ph-hanbit', hospital: '새길의원', amount: 3_000_000, verified: true, ...over });
const entry = (over: object = {}) => ({ ...fields(), requestId: randomUUID(), ...over });
const refused = async (res: Response, code: ErrorCode, why?: string) => {
  assert.deepEqual([res.status, await res.json()], [ERRORS[code].status, { error: { code, message: ERRORS[code].message } }], why ?? code);
};
const count = async (month = DEC) => Number((await appPool().query('SELECT count(*)::int AS n FROM prescriptions WHERE month = $1', [month])).rows[0].n);
// 시험마다 11월 뒤의 달을 비우고 시작한다. 12월을 확정하는 시험은 맨 뒤에 있다
beforeEach(() => appPool().query('DELETE FROM prescriptions WHERE month > $1', [MONTH]));

const WHO = { owner: 'owner', accountant: 'accountant', viewer: 'viewer', dealer: 'dealer2', prescriber: 'prescriber' } as const;

test('역할 다섯 × API: 정한 역할만 열리고 나머지는 403 이다. 로그인하지 않으면 모두 401 이다', async (t) => {
  quiet(t);
  const id = (await (await post('prescriber', entry())).json()).prescription.id;
  // 앞의 값이 틀린 쓰기다. 권한이 있으면 400 이나 409 까지 간다. 자료는 바뀌지 않는다
  const apis: [string, (who: string | null) => Promise<Response>, Record<keyof typeof WHO, number>][] = [
    ['달 목록', months, { owner: 200, accountant: 200, viewer: 200, dealer: 200, prescriber: 200 }],
    ['처방 목록', (who) => list(who), { owner: 200, accountant: 403, viewer: 403, dealer: 403, prescriber: 200 }],
    ['넣기', (who) => post(who, {}), { owner: 403, accountant: 403, viewer: 403, dealer: 403, prescriber: 400 }],
    ['여러 줄 넣기', (who) => bulk(who, {}), { owner: 403, accountant: 403, viewer: 403, dealer: 403, prescriber: 400 }],
    ['틀린 달에 여러 줄 넣기', (who) => bulk(who, {}, 'x'), { owner: 403, accountant: 403, viewer: 403, dealer: 403, prescriber: 400 }],
    ['고치기', (who) => put(who, id, {}), { owner: 403, accountant: 403, viewer: 403, dealer: 403, prescriber: 400 }],
    ['확정', (who) => confirming(who, {}), { owner: 400, accountant: 403, viewer: 403, dealer: 403, prescriber: 403 }],
    ['정산', (who) => settlement(who), { owner: 200, accountant: 200, viewer: 200, dealer: 200, prescriber: 403 }],
    ['엑셀', (who) => settlement(who, MONTH, '?format=csv'), { owner: 200, accountant: 200, viewer: 200, dealer: 200, prescriber: 403 }],
    ['대시보드', (who) => dashboard(who), { owner: 200, accountant: 200, viewer: 200, dealer: 200, prescriber: 403 }],
    // 달이 틀려도 권한이 먼저다
    ['틀린 달의 정산', (who) => settlement(who, 'x'), { owner: 400, accountant: 400, viewer: 400, dealer: 400, prescriber: 403 }],
    ['틀린 달의 처방', (who) => list(who, 'x'), { owner: 400, accountant: 403, viewer: 403, dealer: 403, prescriber: 400 }],
  ];
  for (const [name, call, want] of apis) {
    await refused(await call(null), 'login_required', name);
    for (const role of Object.keys(WHO) as (keyof typeof WHO)[]) {
      const res = await call(WHO[role]);
      assert.equal(res.status, want[role], `${name} ${role}`);
      assert.equal(res.headers.get('cache-control'), 'no-store', `${name} ${role}`);
      if (res.status === 403) await refused(res, 'forbidden', `${name} ${role}`);
      if (res.status === 200) assert.equal(res.headers.get('x-viewer'), role === 'dealer' ? 'dealer/d-02' : role, `${name} ${role}`);
    }
  }
});

test('달 목록: 처방이나 확정 기록이 있는 달을 최근 것부터 준다. 확인하지 않은 처방만 있어도 있는 달이다', async () => {
  const known = [{ month: '2026-11', status: 'draft' }, { month: '2026-10', status: 'confirmed' }];
  assert.deepEqual(await (await months('viewer')).json(), { months: known });
  await post('prescriber', entry({ verified: false }));
  const bodies = await Promise.all(Object.values(WHO).map(async (id) => (await months(id)).json()));
  for (const body of bodies) assert.deepEqual(body, { months: [{ month: DEC, status: 'draft' }, ...known] });
});

test('달 목록: 처방 없이 확정 기록만 남은 달도 있고, 빈 DB 면 비어 있다', async (t) => {
  const first = await openDb(smallData());
  t.after(first.drop);
  await confirm(MONTH, new Date(), first.pool);
  const { confirmed } = await loadMonth(MONTH, first.pool);
  const only = await openDb({ ...smallData(), prescriptions: [], confirmed });
  t.after(only.drop);
  assert.deepEqual(await listMonths(only.pool), [{ month: MONTH, status: 'confirmed' }]);
  const empty = await openDb();
  t.after(empty.drop);
  assert.deepEqual(await listMonths(empty.pool), []);
});

test('처방 목록: 정한 칸만 있고, 고를 수 있는 딜러와 제약사는 ID 와 이름뿐이다', async () => {
  const body = await (await list('prescriber', MONTH)).json();
  assert.deepEqual(Object.keys(body), ['month', 'status', 'prescriptions', 'dealers', 'pharmas']);
  assert.deepEqual([body.month, body.status, body.prescriptions.length, body.dealers.length, body.pharmas.length], [MONTH, 'draft', 29, 10, 6]);
  assert.deepEqual(body.prescriptions[0], { id: 'rx-1101', dealerId: 'd-01', pharmaId: 'ph-nuri', hospital: '서울연세내과', amount: 3_333_333, verified: true, version: 1 });
  for (const p of body.prescriptions) assert.deepEqual(Object.keys(p), ['id', 'dealerId', 'pharmaId', 'hospital', 'amount', 'verified', 'version']);
  assert.deepEqual(body.dealers[0], { id: 'd-01', name: '김민수' });
  assert.deepEqual(body.pharmas.find((p: { id: string }) => p.id === 'ph-hanbit'), { id: 'ph-hanbit', name: '한빛제약' });
  for (const x of [...body.dealers, ...body.pharmas]) assert.deepEqual(Object.keys(x), ['id', 'name']);
  // 대표도 같은 것을 본다
  assert.deepEqual(await (await list('owner', MONTH)).json(), body);
});

test('처방 목록: 확정한 달은 확정한 때와 함께 읽기만 되고, 처방이 없는 달은 빈 목록이다', async () => {
  const done = await (await list('prescriber', '2026-10')).json();
  assert.deepEqual([done.status, typeof done.confirmedAt, done.prescriptions.length], ['confirmed', 'string', 11]);
  const none = await (await list('prescriber', '2027-01')).json();
  assert.deepEqual([none.month, none.status, none.prescriptions, none.dealers.length, none.pharmas.length], ['2027-01', 'draft', [], 10, 6]);
});

test('넣기: 서버가 ID 를 만들고 201 로 돌려준다. 보낸 거래처의 앞뒤 빈칸은 지운다', async () => {
  const res = await post('prescriber', entry({ hospital: ' 새길의원　' }));
  const { prescription } = await res.json();
  assert.deepEqual([res.status, res.headers.get('x-viewer')], [201, 'prescriber']);
  assert.match(prescription.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...prescription, id: '' }, { id: '', ...fields(), version: 1 });
  assert.deepEqual((await (await list('prescriber')).json()).prescriptions, [prescription]);
});

/** [이름, 바꿀 칸, 오류]. undefined 면 그 칸이 빠진다 */
const BAD: [string, object, ErrorCode][] = [
  ...[undefined, null, '', 1, 'd-99', '__proto__', '\u0000', ['d-01']].map((v): [string, object, ErrorCode] => [`딜러 ${JSON.stringify(v)}`, { dealerId: v }, 'dealer_invalid']),
  ...[undefined, null, '', 1, 'ph-x', 'constructor', '\u0000'].map((v): [string, object, ErrorCode] => [`제약사 ${JSON.stringify(v)}`, { pharmaId: v }, 'pharma_invalid']),
  ...[undefined, null, '', ' ', '\u3000\uFEFF', 1, {}, '가'.repeat(101), '새길\n의원', '새길\u0000의원', '\u200B', '\uD800', '\u202E의원'].map((v): [string, object, ErrorCode] => [`거래처 ${JSON.stringify(v)?.slice(0, 20)}`, { hospital: v }, 'hospital_invalid']),
  ...[undefined, null, '', '1000', -1, 0.5, 100_000_000_001, 1e300, true, [1]].map((v): [string, object, ErrorCode] => [`금액 ${JSON.stringify(v)}`, { amount: v }, 'amount_invalid']),
  ...[undefined, null, 'true', 0, 1].map((v): [string, object, ErrorCode] => [`확인 ${JSON.stringify(v)}`, { verified: v }, 'verified_invalid']),
  // 이영희는 다온약품과 거래하지 않는다
  ['율이 없는 짝', { dealerId: 'd-02', pharmaId: 'ph-daon' }, 'pair_invalid'],
  ['율이 없는 짝(미확인)', { dealerId: 'd-02', pharmaId: 'ph-daon', verified: false }, 'pair_invalid'],
  ...[{ month: '2026-11' }, { id: 'rx-1' }, { payout: 1 }, { dealerRateBp: 1 }, { __proto: 1 }].map((v): [string, object, ErrorCode] => [`모르는 칸 ${Object.keys(v)[0]}`, v, 'body_invalid']),
];
const NOT_JSON: [string, Extra, ErrorCode][] = [
  ['빈 본문', { raw: '' }, 'body_invalid'],
  ['깨진 JSON', { raw: '{' }, 'body_invalid'],
  ...['null', '[]', '"x"', '1'].map((raw): [string, Extra, ErrorCode] => [raw, { raw }, 'body_invalid']),
  ['폼', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 'json_required'],
  ['글자', { headers: { 'content-type': 'text/plain; application/json' } }, 'json_required'],
  ['비슷한 형식', { headers: { 'content-type': 'application/jsonp' } }, 'json_required'],
  ['다른 사이트', { headers: { origin: 'http://evil.example.com' } }, 'origin_invalid'],
  ['다른 포트', { headers: { origin: 'http://localhost:9999' } }, 'origin_invalid'],
  ['출처를 숨김', { headers: { origin: 'null' } }, 'origin_invalid'],
];

test('넣기와 고치기: 틀린 값은 정해진 문장으로 거절하고 아무것도 바뀌지 않는다', async (t) => {
  quiet(t);
  const { prescription } = await (await post('prescriber', entry())).json();
  for (const [name, over, code] of BAD) {
    await refused(await post('prescriber', entry(over)), code, `넣기 ${name}`);
    await refused(await put('prescriber', prescription.id, { ...fields(over), version: 1 }), code, `고치기 ${name}`);
  }
  for (const [name, extra, code] of NOT_JSON) {
    await refused(await post('prescriber', entry(), DEC, extra), code, `넣기 ${name}`);
    await refused(await put('prescriber', prescription.id, { ...fields(), version: 1 }, DEC, extra), code, `고치기 ${name}`);
    await refused(await confirming('owner', { version: 'x' }, DEC, extra), code, `확정 ${name}`);
  }
  for (const requestId of [undefined, null, '', 'x', 1, `${randomUUID()}0`]) await refused(await post('prescriber', entry({ requestId })), 'body_invalid', String(requestId));
  for (const version of [undefined, null, '1', 0, -1, 1.5, 2_147_483_648]) await refused(await put('prescriber', prescription.id, { ...fields(), version }), 'body_invalid', String(version));
  for (const version of [undefined, null, 1, '']) await refused(await confirming('owner', { version }), 'body_invalid', String(version));
  await refused(await confirming('owner', { version: 'x', month: DEC }), 'body_invalid');
  for (const month of ['', '2026-13', 'x', '\u0000']) {
    await refused(await post('prescriber', entry(), month), 'month_invalid');
    await refused(await put('prescriber', prescription.id, { ...fields(), version: 1 }, month), 'month_invalid');
    await refused(await confirming('owner', { version: 'x' }, month), 'month_invalid');
  }
  for (const id of ['x', '', '\u0000', "' OR 1=1 --", '__proto__']) await refused(await put('prescriber', id, { ...fields(), version: 1 }), 'prescription_unknown', id);
  // 다른 달의 처방은 이 달의 주소로 고칠 수 없다
  await refused(await put('prescriber', 'rx-1101', { ...fields(), version: 1 }), 'prescription_unknown');
  assert.deepEqual((await (await list('prescriber')).json()).prescriptions, [prescription]);
});

test('넣기: 경계값 0원과 1,000억 원, 백 자 거래처, 같은 출처는 된다', async () => {
  for (const [over, extra] of [[{ amount: 0 }, {}], [{ amount: 100_000_000_000, verified: false }, {}], [{ hospital: '가'.repeat(100) }, {}], [{}, { headers: { origin: 'http://localhost' } }], [{}, { headers: { origin: 'https://app.example.com', host: 'app.example.com', 'content-type': 'application/json; charset=utf-8' } }]] as [object, Extra][])
    assert.equal((await post('prescriber', entry(over), DEC, extra)).status, 201, JSON.stringify([over, extra]).slice(0, 80));
  assert.equal(await count(), 5);
});

test('넣기: 아직 오지 않은 달은 거절한다. 달은 한국 날짜로 본다', async (t) => {
  quiet(t);
  for (const month of ['2027-01', '9999-12']) await refused(await post('prescriber', entry(), month), 'month_future');
  // 한국은 1월 1일 0시다
  mock.timers.setTime(Date.parse('2026-12-31T14:59:59Z'));
  await refused(await post('prescriber', entry(), '2027-01'), 'month_future');
  mock.timers.setTime(Date.parse('2026-12-31T15:00:00Z'));
  assert.equal((await post('prescriber', entry(), '2027-01')).status, 201);
  mock.timers.setTime(Date.parse('2026-12-22T03:00:00Z'));
  await appPool().query("DELETE FROM prescriptions WHERE month = '2027-01'");
});

test('넣기: 2000년 1월보다 이른 달은 거절한다. 해를 잘못 적은 처방이 지울 수 없는 달을 만들지 않는다', async (t) => {
  quiet(t);
  for (const month of ['0000-01', '1026-11', '1999-12']) {
    // 거절되지 않으면 다음 시험에 남지 않게 지운다
    t.after(() => appPool().query('DELETE FROM prescriptions WHERE month = $1', [month]));
    await refused(await post('prescriber', entry(), month), 'month_too_early', month);
    assert.equal(await count(month), 0);
  }
  t.after(() => appPool().query("DELETE FROM prescriptions WHERE month = '2000-01'"));
  assert.equal((await post('prescriber', entry(), '2000-01')).status, 201);
});

test('넣기: 정산 한 줄의 합이 상한을 넘게 하면 거절해, 그 달의 정산이 멈추지 않는다', async (t) => {
  quiet(t);
  assert.equal((await post('prescriber', entry({ amount: 100_000_000_000 }))).status, 201);
  await refused(await post('prescriber', entry({ amount: 1 })), 'line_out_of_range');
  // 다른 딜러가 같은 제약사에 넣어 회사 전체 합계가 상한을 넘는 것은 정상이다. 1,000억 × 45% = 450억, × 30% = 300억 / 1원은 0원
  assert.equal((await post('prescriber', entry({ dealerId: 'd-02', amount: 1 }))).status, 201);
  const body = await (await settlement('owner')).json();
  assert.deepEqual(body.totals, { prescriptionAmount: 100_000_000_001, received: 45_000_000_000, payout: 30_000_000_000, companyMargin: 15_000_000_000 });
});

test('같은 처방이 두 번 들어가지 않는다: 같은 요청을 다시 보내면 앞에 넣은 것을 돌려준다', async (t) => {
  quiet(t);
  const body = entry();
  const all = await Promise.all(Array.from({ length: 6 }, async () => (await post('prescriber', body)).json()));
  assert.equal(await count(), 1);
  for (const one of all) assert.deepEqual(one, all[0]);
  // 같은 요청 번호로 다른 내용을 보내면 앞의 것이 들어갔다고 알린다
  await refused(await post('prescriber', { ...body, amount: 1 }), 'prescription_duplicate');
  await refused(await post('prescriber', body, '2026-11'), 'prescription_duplicate');
  // 내용이 같아도 새로 넣는 것이면 따로 들어간다
  assert.equal((await post('prescriber', { ...body, requestId: randomUUID() })).status, 201);
  assert.equal(await count(), 2);
});

test('같은 내용의 처방: 막지 않고 답에 duplicate 를 싣는다. 확인 여부는 달라도 같은 처방으로 본다', async () => {
  const flag = async (res: Response) => {
    const body = await res.json();
    assert.equal(res.status, 201);
    return body.duplicate;
  };
  const first = entry();
  assert.equal(await flag(await post('prescriber', first)), undefined);
  // 다시 보낸 같은 요청은 자기 자신과 견주지 않는다
  assert.equal(await flag(await post('prescriber', first)), undefined);
  for (const over of [{ dealerId: 'd-02' }, { pharmaId: 'ph-nuri' }, { hospital: '다른의원' }, { amount: 3_000_001 }]) assert.equal(await flag(await post('prescriber', entry(over))), undefined, JSON.stringify(over));
  // 풀어 쓴 한글과 앞뒤 빈칸도 같은 거래처다
  assert.equal(await flag(await post('prescriber', entry({ verified: false, hospital: ` ${'새길의원'.normalize('NFD')}` }))), true);
  assert.equal(await count(), 6);
});

const results = async (res: Response) => {
  const body = await res.json();
  assert.deepEqual([res.status, Object.keys(body)], [200, ['results']], JSON.stringify(body).slice(0, 200));
  return body.results as { prescription?: { id: string; amount: number; version: number }; duplicate?: true; error?: { code: ErrorCode; message: string } }[];
};
/** 줄마다의 답을 짧게: 저장한 금액이나 오류 코드 */
const brief = (all: Awaited<ReturnType<typeof results>>) => all.map((r) => r.error?.code ?? r.prescription!.amount);

test('여러 줄: 맞는 줄은 저장하고 틀린 줄은 그 줄만 거절한다. 답은 보낸 차례다', async () => {
  const items = [entry({ amount: 1 }), ...BAD.map(([, over]) => entry(over)), null, 'x', [], entry({ requestId: 'x' }), entry({ requestId: undefined }), entry({ amount: 2, hospital: ' 둘의원 ' })];
  const all = await results(await bulk('prescriber', { items }));
  assert.deepEqual(brief(all), [1, ...BAD.map(([, , code]) => code), ...Array(5).fill('body_invalid'), 2]);
  for (const { error } of all) if (error) assert.deepEqual(error, { code: error.code, message: ERRORS[error.code].message });
  const saved = all.flatMap((r) => (r.prescription ? [r.prescription] : []));
  assert.deepEqual(saved[1], { ...fields({ amount: 2, hospital: '둘의원' }), id: saved[1]!.id, version: 1 });
  const listed = (await (await list('prescriber')).json()).prescriptions;
  assert.deepEqual(listed, saved.toSorted((a, b) => (a.id < b.id ? -1 : 1)));
});

test('여러 줄: 틀린 줄을 섞어도 거래하는 짝은 저장된다. 저장하지 않고 짝을 알아내는 길이 없다', async () => {
  const { dealers, pharmas } = await (await list('prescriber')).json();
  const items = dealers.flatMap((d: { id: string }) => pharmas.map((p: { id: string }) => entry({ dealerId: d.id, pharmaId: p.id, amount: 0 })));
  const all = await results(await bulk('prescriber', { items: [entry({ amount: -1 }), ...items, entry({ dealerId: 'd-99' })] }));
  const known = all.filter((r) => r.prescription).length;
  assert.ok(known > 0 && known < 60);
  assert.equal(all.filter((r) => r.error?.code === 'pair_invalid').length, 60 - known);
  assert.equal(await count(), known);
});

test('여러 줄: 앞의 줄이 뒤 줄의 한도에 들어간다. 거절된 줄과 미확인 줄은 세지 않는다', async () => {
  await post('prescriber', entry({ amount: 10_000_000_000 }));
  const amounts: [number, object?][] = [[60_000_000_000], [30_000_000_001], [90_000_000_000, { verified: false }], [30_000_000_000], [1], [0], [100_000_000_000, { dealerId: 'd-02' }]];
  const all = await results(await bulk('prescriber', { items: amounts.map(([amount, over]) => entry({ amount, ...over })) }));
  assert.deepEqual(brief(all), [60_000_000_000, 'line_out_of_range', 90_000_000_000, 30_000_000_000, 'line_out_of_range', 0, 100_000_000_000]);
  assert.equal((await settlement('owner')).status, 200);
});

test('여러 줄: 다시 보내면 앞에 저장한 것을 같은 답으로 돌려주고, 고친 줄과 새 줄만 들어간다', async () => {
  const items = [entry({ amount: 1 }), entry({ dealerId: 'd-99' }), entry({ amount: 2 }), entry({ amount: 2 })];
  const first = await results(await bulk('prescriber', { items }));
  assert.deepEqual(first.map((r) => r.duplicate), [undefined, undefined, true, true]);
  assert.deepEqual(await results(await bulk('prescriber', { items })), first);
  assert.equal(await count(), 3);
  // 하나씩 넣기와도 요청 번호를 나눠 쓴다. 번호의 대소문자는 가리지 않는다
  const again = await results(await bulk('prescriber', { items: [{ ...items[0], requestId: items[0]!.requestId.toUpperCase() }, { ...items[1], dealerId: 'd-01', amount: 5 }, { ...items[2], amount: 3 }, entry({ amount: 4 })] }));
  assert.deepEqual(brief(again), [1, 5, 'prescription_duplicate', 4]);
  assert.equal((await (await post('prescriber', items[0])).json()).prescription.id, first[0]!.prescription!.id);
  // 다른 달로 보내면 앞의 것이 들어갔다고 알린다
  assert.deepEqual(brief(await results(await bulk('prescriber', { items: [items[0]] }, MONTH))), ['prescription_duplicate']);
  assert.equal(await count(), 5);
});

test('여러 줄: 이미 있는 것과 같은 줄, 한 요청 안에서 서로 같은 줄에 duplicate 를 싣는다', async () => {
  await post('prescriber', entry());
  const all = await results(await bulk('prescriber', { items: [entry({ verified: false }), entry({ amount: 7 }), entry({ amount: 7 }), entry({ amount: 8 }), entry({ amount: 8, dealerId: 'd-99' })] }));
  assert.deepEqual(all.map((r) => r.duplicate ?? r.error?.code), [true, true, true, undefined, 'dealer_invalid']);
});

test('여러 줄: 달이나 요청 전체가 틀리면 오류 하나로 거절하고 아무것도 저장하지 않는다', async (t) => {
  quiet(t);
  const items = [entry()];
  for (const [month, code] of [['x', 'month_invalid'], ['\u0000', 'month_invalid'], ['1999-12', 'month_too_early'], ['2027-01', 'month_future'], ['2026-10', 'month_confirmed']] as const) await refused(await bulk('prescriber', { items }, month), code, month);
  // 틀린 줄뿐이어도 확정한 달이면 전체의 오류다
  await refused(await bulk('prescriber', { items: [null] }, '2026-10'), 'month_confirmed');
  for (const body of [{}, { items: null }, { items: {} }, { items: 'x' }, { items, month: DEC }]) await refused(await bulk('prescriber', body), 'body_invalid', JSON.stringify(body));
  await refused(await bulk('prescriber', { items: [] }), 'items_invalid');
  await refused(await bulk('prescriber', { items: Array.from({ length: 501 }, () => entry()) }), 'items_invalid');
  const twice = entry();
  await refused(await bulk('prescriber', { items: [entry(), twice, { ...twice, requestId: twice.requestId.toUpperCase(), amount: 1 }] }), 'body_invalid');
  for (const [name, extra, code] of NOT_JSON) await refused(await bulk('prescriber', { items }, DEC, extra), code, name);
  // 본문의 상한은 512KB 다. 크기를 거짓으로 알려도 받으면서 센다
  const raw = JSON.stringify({ items });
  const sized = (bytes: number) => raw + ' '.repeat(bytes - Buffer.byteLength(raw));
  await refused(await bulk('prescriber', null, DEC, { raw: sized(512 * 1024 + 1) }), 'body_too_large');
  await refused(await bulk('prescriber', null, DEC, { raw: sized(512 * 1024 + 1), headers: { 'content-length': '10' } }), 'body_too_large');
  assert.equal(await count(), 0);
  assert.equal((await bulk('prescriber', null, DEC, { raw: sized(512 * 1024) })).status, 200);
});

test('여러 줄: 일부만 저장된 요청을 확정한 뒤 다시 보내면, 저장된 줄은 앞의 답을 주고 나머지는 줄마다 확정한 달이라고 답한다', async (t) => {
  const { pool, drop } = await openDb(smallData());
  t.after(drop);
  const item = (over: object = {}) => ({ dealerId: 'd-x1', pharmaId: 'p-a', hospital: '새길의원', amount: 1, verified: true, requestId: randomUUID(), ...over });
  const [one, noDealer, two] = [item(), item({ dealerId: 'd-99' }), item({ amount: 2 })];
  const items = [one, noDealer, two, new AppError('amount_invalid')];
  const codes = (all: Awaited<ReturnType<typeof addPrescriptions>>) => all.map((r) => (r instanceof AppError ? r.code : r.prescription.amount));
  const first = await addPrescriptions(MONTH, items, pool);
  assert.deepEqual(codes(first), [1, 'dealer_invalid', 2, 'amount_invalid']);
  await confirm(MONTH, new Date(), pool);
  const all = async () => (await pool.query('SELECT * FROM prescriptions WHERE month = $1 ORDER BY id', [MONTH])).rows;
  const before = await all();

  const again = await addPrescriptions(MONTH, items, pool);
  assert.deepEqual(codes(again), [1, 'month_confirmed', 2, 'month_confirmed']);
  assert.deepEqual([(again[0] as { prescription: object }).prescription, (again[2] as { prescription: object }).prescription], [(first[0] as { prescription: object }).prescription, (first[2] as { prescription: object }).prescription]);
  // 새 줄은 짝이 맞든 틀리든 답이 같다. 저장된 줄도 내용을 바꿔 보내면 앞의 답을 주지 않는다
  assert.deepEqual(codes(await addPrescriptions(MONTH, [one, item(), item({ pharmaId: 'p-9' }), { ...two, amount: 3 }], pool)), [1, 'month_confirmed', 'month_confirmed', 'prescription_duplicate']);
  // 이 달에 저장된 줄이 하나도 없으면 전체를 거절한다. 다른 달에 저장된 줄은 세지 않는다
  await assert.rejects(addPrescriptions(MONTH, [noDealer, new AppError('amount_invalid')], pool), { code: 'month_confirmed' });
  const other = item();
  await addPrescriptions('2026-09', [other], pool);
  await assert.rejects(addPrescriptions(MONTH, [other, item()], pool), { code: 'month_confirmed' });
  assert.deepEqual(await all(), before);
});

test('여러 줄: 500줄이 한 번에 들어가고, DB 를 오가는 횟수는 줄 수와 상관없다', async (t) => {
  const pool = await open(t);
  const make = (n: number) => Array.from({ length: n }, (_, i) => ({ ...draft({ amount: i, hospital: '가'.repeat(100) }), requestId: randomUUID() }));
  const queries = async (n: number) => {
    const client = await pool.connect();
    client.release();
    const query = t.mock.method(client, 'query');
    const saved = await addPrescriptions(MONTH, make(n), pool);
    query.mock.restore();
    assert.equal(saved.length, n);
    return query.mock.callCount();
  };
  const one = await queries(1);
  assert.ok(one > 3);
  assert.equal(await queries(500), one);
  assert.equal((await pool.query('SELECT FROM prescriptions')).rowCount, 4 + 501);
  // 가장 긴 줄 500개도 본문 상한 안이다
  assert.equal((await bulk('prescriber', { items: Array.from({ length: 500 }, (_, i) => entry({ amount: 99_999_999_000 + i, verified: false, hospital: '𠮷'.repeat(50) })) })).status, 200);
});

test('고치기: 판이 하나씩 오르고, 옛 판을 보고 고친 사람은 409 다', async (t) => {
  quiet(t);
  const { prescription } = await (await post('prescriber', entry())).json();
  const change = (over: object, version: number) => put('prescriber', prescription.id, { ...fields(over), version });
  const res = await change({ amount: 5, dealerId: 'd-02', pharmaId: 'ph-nuri', hospital: '다른의원', verified: false }, 1);
  const next = { id: prescription.id, dealerId: 'd-02', pharmaId: 'ph-nuri', hospital: '다른의원', amount: 5, verified: false, version: 2 };
  assert.deepEqual([res.status, res.headers.get('x-viewer'), await res.json()], [200, 'prescriber', { prescription: next }]);
  await refused(await change({ amount: 6 }, 1), 'prescription_changed');
  await refused(await change({ amount: 6 }, 3), 'prescription_changed');
  // 둘이 함께 같은 판을 고치면 하나만 된다
  const both = await Promise.all([change({ amount: 7 }, 2), change({ amount: 8 }, 2), change({ amount: 9 }, 2)]);
  assert.deepEqual(both.map((r) => r.status).toSorted(), [200, 409, 409]);
  const [now] = (await (await list('prescriber')).json()).prescriptions;
  assert.deepEqual([now.version, now.amount], [3, 7 + both.findIndex((r) => r.status === 200)]);
  // psql 로 직접 고쳐도 판이 오른다
  await appPool().query('UPDATE prescriptions SET amount = 1 WHERE id = $1', [prescription.id]);
  await refused(await change({ amount: 6 }, 3), 'prescription_changed');
});

test('고치기: 옛 판이거나 확정한 달이면 어떤 짝을 보내도 답이 같다. 자료를 바꾸지 않고 거래하는 짝을 알아낼 수 없다', async (t) => {
  quiet(t);
  const { prescription } = await (await post('prescriber', entry())).json();
  const { dealers, pharmas } = await (await list('prescriber')).json();
  const pairs = [...dealers, { id: 'd-99' }].flatMap((d: { id: string }) => [...pharmas, { id: 'ph-x' }].map((p: { id: string }) => ({ dealerId: d.id, pharmaId: p.id })));
  assert.equal(pairs.length, 77);
  for (const pair of pairs)
    for (const over of [pair, { ...pair, amount: 100_000_000_000 }]) {
      await refused(await put('prescriber', prescription.id, { ...fields(over), version: 2 }), 'prescription_changed', JSON.stringify(over));
      await refused(await put('prescriber', 'rx-1001', { ...fields(over), version: 1 }, '2026-10'), 'month_confirmed', JSON.stringify(over));
      await refused(await put('prescriber', 'x', { ...fields(over), version: 1 }), 'prescription_unknown', JSON.stringify(over));
      await refused(await post('prescriber', entry(over), '2026-10'), 'month_confirmed', JSON.stringify(over));
    }
  assert.deepEqual((await (await list('prescriber')).json()).prescriptions, [prescription]);
});

test('처방 담당의 응답, 오류 글, 헤더 어디에도 숨긴 값이 없다', async (t) => {
  quiet(t);
  const id = (await (await post('prescriber', entry({ amount: 3_000_001 }))).json()).prescription.id;
  const all = [
    await list('prescriber', '2026-10'), await list('prescriber', MONTH), await list('prescriber'), await months('prescriber'),
    await post('prescriber', entry()), await put('prescriber', id, { ...fields(), version: 1 }), await put('prescriber', id, { ...fields(), version: 1 }),
    ...(await Promise.all(BAD.map(([, over]) => post('prescriber', entry(over))))),
    await bulk('prescriber', { items: BAD.map(([, over]) => entry(over)) }), await bulk('prescriber', { items: [entry()] }, '2026-10'), await bulk('prescriber', { items: [] }),
    await post('prescriber', entry(), '2026-10'), await post('prescriber', entry({ amount: 100_000_000_000 })),
    await settlement('prescriber', MONTH), await settlement('prescriber', '2026-10', '?format=csv'), await settlement('prescriber', MONTH, '?dealer=d-99'), await dashboard('prescriber', MONTH), await confirming('prescriber', { version: 'x' }, MONTH),
    await ME(await request('prescriber', 'GET', '/api/session')),
  ];
  const text = (await Promise.all(all.map(async (res) => `${res.status} ${JSON.stringify([...res.headers])} ${await res.text()}`))).join('\n');
  assert.ok(text.includes('서울연세내과') && text.includes('처방 담당'));
  for (const secret of ['수수료', 'rate', 'Rate', '율', 'hreshold', '기준', 'eceived', 'payout', 'argin', '수익', '지급', '%']) assert.ok(!text.includes(secret), secret);
  // 처방 ID 와 금액에 우연히 든 숫자는 빼고, 숫자 하나로 나온 것만 본다
  const numbers = new Set(text.replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '').match(/\d+/g));
  assert.ok(numbers.has('3333333'));
  // 한빛제약의 받는 율 45% 와 김민수의 30%, 누리바이오와 해솔바이오의 지급 기준, 11월과 10월의 받은 수수료·지급액·회사 수익, 이번에 넣은 처방의 금액
  for (const secret of [4500, 3000, 10_000_000, 8_000_000, 15_300_173, 10_398_573, 4_901_600, 1_349_999, 909_308, 440_691, 1_350_000, 900_000, 450_000]) assert.ok(!numbers.has(String(secret)), String(secret));
});

test('미확인 건수: 확정할 수 있는 달의 대표에게만, 조건과 상관없이 그 달 전체의 것을 준다', async () => {
  // 다른 역할의 답은 미확인 처방이 들어오기 전과 한 글자도 다르지 않아야 한다
  const others = async () => {
    const all = [];
    for (const id of ['accountant', 'viewer', 'dealer1', 'dealer2']) for (const query of ['', '?format=csv', '?q=%EC%83%88%EA%B8%B8']) all.push(await settlement(id, DEC, query));
    for (const id of ['owner', 'accountant', 'viewer', 'dealer1']) all.push(await dashboard(id));
    all.push(await settlement('owner', DEC, '?format=csv'));
    return Promise.all(all.map(async (res) => [res.status, [...res.headers], await res.text()]));
  };
  const owner = async (query = '', month = DEC) => (await settlement('owner', month, query)).json();
  await post('prescriber', entry());
  const [first, before] = [await owner(), await others()];
  assert.equal(first.unverifiedCount, 0);
  await post('prescriber', entry({ verified: false, amount: 0 }));
  await post('prescriber', entry({ verified: false, dealerId: 'd-02' }));
  const next = await owner();
  assert.equal(next.unverifiedCount, 2);
  // 미확인 처방만 더해져도 대표가 본 것은 옛것이 된다
  assert.notEqual(next.version, first.version);
  assert.deepEqual({ ...next, version: '', unverifiedCount: 0 }, { ...first, version: '' });
  for (const query of ['?dealer=d-01', '?q=%EC%97%86%EB%8A%94%EA%B3%B3', '?met=yes', '?pharma=x']) {
    const { version, unverifiedCount } = await owner(query);
    assert.deepEqual([version, unverifiedCount], [next.version, 2], query);
  }
  assert.deepEqual(await others(), before);
  assert.ok(!JSON.stringify(before).includes('nverified'));
  // 예시 자료의 11월은 미확인이 2건이다. 확정한 달에는 확정할 것이 없어 싣지 않는다
  assert.equal((await owner('', MONTH)).unverifiedCount, 2);
  assert.ok(!('unverifiedCount' in (await owner('', '2026-10'))));
});

test('첫 화면: 가장 최근 달로 보낸다. 처방 담당은 자기 화면으로, 로그인하지 않았으면 로그인 화면으로 간다', async () => {
  const home = async (id: string | null) => {
    const res = await HOME(await request(id, 'GET', '/api/home'));
    assert.deepEqual([res.status, res.headers.get('cache-control')], [307, 'no-store']);
    return res.headers.get('location');
  };
  assert.deepEqual(await Promise.all(['owner', 'dealer2', 'prescriber', null].map(home)), ['/owner/dashboard/2026-11', '/dealer/dashboard/d-02/2026-11', '/prescriber/2026-11', '/login']);
  await post('prescriber', entry());
  assert.equal(await home('owner'), '/owner/dashboard/2026-12');
  const login = async (id: string) => (await LOGIN(new Request('http://localhost/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, password: ACCOUNTS.find((a) => a.id === id)!.password }) }))).json();
  assert.deepEqual([await login('prescriber'), await login('viewer')], [{ home: '/prescriber/2026-12' }, { home: '/viewer/dashboard/2026-12' }]);
});

test('첫 화면: DB 가 비었으면 이번 달로 로그인된다. DB 가 안 되면 화면은 열고 로그인은 503 이다', async (t) => {
  quiet(t);
  const empty = await openDb();
  t.after(empty.drop);
  const real = appPool();
  const login = () => LOGIN(new Request('http://localhost/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'owner', password: 'owner1234' }) }));
  const cookie = await loginCookie('owner');
  const home = async () => (await HOME(new Request('http://localhost/api/home', { headers: { cookie } }))).headers.get('location');
  const connect = t.mock.method(real, 'connect', () => empty.pool.connect());
  const res = await login();
  assert.deepEqual([res.status, await res.json()], [200, { home: '/owner/dashboard/2026-12' }]);
  assert.equal(await home(), '/owner/dashboard/2026-12');
  connect.mock.mockImplementation(() => Promise.reject(new Error('down')));
  assert.equal(await home(), '/owner/dashboard/2026-12');
  await refused(await login(), 'data_unavailable');
});

const open = async (t: TestContext, data = smallData()) => {
  const db = await openDb(data);
  t.after(db.drop);
  return db.pool;
};
const waiting = async (pool: Pool, n: number) => {
  for (let i = 0; i < 300; i++) {
    const { rows } = await pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0 AND EXISTS (SELECT FROM pg_locks l WHERE l.pid = pg_stat_activity.pid AND l.relation IN ('data_version'::regclass, 'confirmed_rows'::regclass))");
    if (rows[0].n >= n) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail(`${n}개가 기다리지 않는다`);
};
const outcome = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code ?? String(e));
const draft = (over: object = {}) => ({ dealerId: 'd-x1', pharmaId: 'p-a', hospital: '하늘의원', amount: 10, verified: true, ...over });
const add = (pool: Pool, over?: object) => savePrescription(MONTH, draft(over), { requestId: randomUUID() }, pool);

test('확정과 겹칠 때: 확정하는 사이에 온 넣기와 고치기는 기다렸다가 확정된 달이라고 거절된다', async (t) => {
  const pool = await open(t);
  const blocker = await pool.connect();
  try {
    // 확정이 읽기를 마치고 사본을 넣는 자리에서 멈추게 한다
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE confirmed_rows IN SHARE MODE');
    const done = outcome(confirm(MONTH, new Date(), pool));
    await waiting(pool, 1);
    const writes = [outcome(add(pool)), outcome(addPrescriptions(MONTH, [{ ...draft(), requestId: randomUUID() }], pool)), outcome(savePrescription(MONTH, draft(), { id: 'r1', version: 1 }, pool))];
    await waiting(pool, 4);
    await blocker.query('COMMIT');
    assert.deepEqual(await Promise.all([done, ...writes]), ['ok', 'month_confirmed', 'month_confirmed', 'month_confirmed']);
  } finally {
    blocker.release();
  }
  assert.equal((await pool.query('SELECT FROM prescriptions')).rowCount, 4);
});

test('확정과 겹칠 때: 먼저 시작한 넣기가 끝나면 본 판이 옛것이 되어 확정이 거절된다', async (t) => {
  const pool = await open(t);
  const seen = monthVersion(await loadMonth(MONTH, pool));
  const writer = await pool.connect();
  try {
    await writer.query('BEGIN');
    await writer.query("UPDATE prescriptions SET amount = 600011 WHERE id = 'r1'");
    const done = outcome(confirm(MONTH, new Date(), pool, seen));
    await waiting(pool, 1);
    await writer.query('COMMIT');
    assert.equal(await done, 'settlement_changed');
  } finally {
    writer.release();
  }
  assert.equal((await loadMonth(MONTH, pool)).confirmed[MONTH], undefined);
});

test('넣기가 겹칠 때: 같은 요청은 하나만 들어가고, 따로 보면 되는 금액도 합쳐서 상한을 넘으면 하나만 들어간다', async (t) => {
  const pool = await open(t);
  /** 둘이 잠금 앞에서 함께 기다렸다가 이어서 돌게 한다 */
  const together = async (a: () => Promise<unknown>, b: () => Promise<unknown>) => {
    const blocker = await pool.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT version FROM data_version FOR UPDATE');
      const both = [outcome(a()), outcome(b())];
      await waiting(pool, 2);
      await blocker.query('COMMIT');
      return (await Promise.all(both)).toSorted();
    } finally {
      blocker.release();
    }
  };
  const target = { requestId: randomUUID() };
  const same = () => savePrescription(MONTH, draft(), target, pool);
  assert.deepEqual(await together(same, same), ['ok', 'ok']);
  assert.equal((await pool.query('SELECT FROM prescriptions WHERE request_id = $1', [target.requestId])).rowCount, 1);
  const big = () => add(pool, { amount: 60_000_000_000 });
  assert.deepEqual(await together(big, big), ['line_out_of_range', 'ok']);
});

test('판: 그 달의 금액을 바꿀 수 있는 것이 바뀌면 달라지고, 다른 달의 처방으로는 그대로다', async (t) => {
  const pool = await open(t);
  const version = async () => monthVersion(await loadMonth(MONTH, pool));
  let last = await version();
  assert.equal(await version(), last);
  await savePrescription('2026-12', draft(), { requestId: randomUUID() }, pool);
  assert.equal(await version(), last);
  for (const sql of ["UPDATE prescriptions SET amount = amount + 1 WHERE id = 'r1'", "UPDATE prescriptions SET verified = true WHERE id = 'r4'", "UPDATE pharmas SET received_rate_bp = 4400 WHERE id = 'p-a'", "UPDATE pharmas SET monthly_threshold = 1 WHERE id = 'p-b'", "UPDATE dealer_rates SET rate_bp = 1 WHERE dealer_id = 'd-x1'", "UPDATE dealers SET name = '새이름' WHERE id = 'd-x1'"]) {
    await pool.query(sql);
    assert.notEqual(await version(), last, sql);
    last = await version();
  }
  // 확인하지 않은 처방이 새로 들어온 것도 대표가 모르고 확정하면 안 된다
  await add(pool, { verified: false });
  assert.notEqual(await version(), last);
});

test('트리거의 거절도 정해진 코드로 바뀐다. DB 의 원문이 나가지 않는다', async (t) => {
  const pool = await open(t);
  await confirm(MONTH, new Date(), pool);
  const direct = transaction(pool, WRITE, (client) => client.query("UPDATE prescriptions SET amount = 1 WHERE id = 'r1'"));
  await assert.rejects(direct, { name: 'AppError', code: 'month_confirmed', message: ERRORS.month_confirmed.message });
});

test('이미 상한 자료가 있는 달에도, 그 줄과 상관없는 처방은 넣을 수 있다', async (t) => {
  const pool = await open(t, { ...smallData(), prescriptions: [...smallData().prescriptions, rx('r8', 'd-x2', 'p-b', '바다약국', 1, { verified: false })] });
  await pool.query("UPDATE prescriptions SET verified = true WHERE id = 'r8'");
  assert.equal(await outcome(add(pool)), 'ok');
  // 막힌 처방을 확인하지 않은 것으로 돌리는 것도 짝을 고쳐야 된다
  assert.equal(await outcome(savePrescription(MONTH, draft({ dealerId: 'd-x2' }), { id: 'r8', version: 2 }, pool)), 'ok');
});

// 12월을 확정하므로 이 파일의 앱 DB 를 쓰는 시험 가운데 맨 뒤에 둔다
test('이어지는 흐름: 넣기 → 정산 → 고치기 → 확정 → 넣기 거절', async (t) => {
  quiet(t);
  const totals = async () => (await (await settlement('owner')).json()).totals;
  // 기준 3,000,000 과 같아 미충족
  const { prescription } = await (await post('prescriber', entry())).json();
  assert.deepEqual(await totals(), { prescriptionAmount: 3_000_000, received: 0, payout: 0, companyMargin: 0 });
  // 1원 넘으면 충족. 3,000,001 × 45% = 1,350,000.45 / × 30% = 900,000.3
  const edited = await put('prescriber', prescription.id, { ...fields({ amount: 3_000_001 }), version: 1 });
  assert.equal(edited.status, 200);
  const met = { prescriptionAmount: 3_000_001, received: 1_350_000, payout: 900_000, companyMargin: 450_000 };
  assert.deepEqual(await totals(), met);
  // 확인을 끄면 빠지고, 다시 켜면 돌아온다
  await put('prescriber', prescription.id, { ...fields({ amount: 3_000_001, verified: false }), version: 2 });
  const empty = await (await settlement('owner')).json();
  assert.deepEqual([empty.rows, 'version' in empty], [[], false]);
  await refused(await confirming('owner', { version: 'x' }), 'month_empty');
  await put('prescriber', prescription.id, { ...fields({ amount: 3_000_001 }), version: 3 });

  // 판은 대표의 확정 전 달에만 있다
  const { version } = await (await settlement('owner')).json();
  assert.equal(typeof version, 'string');
  assert.equal((await (await settlement('owner', DEC, '?dealer=d-05')).json()).version, version);
  assert.ok(!('version' in (await (await settlement('owner', '2026-10')).json())));
  for (const id of ['accountant', 'viewer', 'dealer1']) assert.ok(!(await (await settlement(id)).text()).includes('version'), id);

  // 대표가 본 뒤에 처방이 더 들어오면 확정하지 않는다
  await post('prescriber', entry({ dealerId: 'd-02', amount: 100, verified: false }));
  await refused(await confirming('owner', { version }), 'settlement_changed');
  assert.equal((await (await settlement('owner')).json()).status, 'draft');
  const fresh = (await (await settlement('owner')).json()).version;
  const both = await Promise.all([confirming('owner', { version: fresh }), confirming('owner', { version: fresh })]);
  assert.deepEqual(both.map((r) => r.status).toSorted(), [200, 409]);
  const ok = both.find((r) => r.status === 200)!;
  assert.deepEqual([ok.headers.get('x-viewer'), await ok.json()], ['owner', { month: DEC, status: 'confirmed', confirmedAt: '2026-12-22T03:00:00.000Z' }]);
  await refused(await confirming('owner', { version: fresh }), 'month_confirmed');
  await refused(await confirming('owner', { version: 'x' }, '2026-09'), 'month_empty');

  await refused(await post('prescriber', entry()), 'month_confirmed');
  await refused(await put('prescriber', prescription.id, { ...fields(), version: 4 }), 'month_confirmed');
  await refused(await put('prescriber', 'x', { ...fields(), version: 1 }), 'month_confirmed');
  const after = await (await settlement('accountant')).json();
  assert.deepEqual([after.status, after.totals], ['confirmed', { prescriptionAmount: 3_000_001, received: 1_350_000, payout: 900_000 }]);
  const listed = await (await list('prescriber')).json();
  assert.deepEqual([listed.status, listed.confirmedAt, listed.prescriptions.length], ['confirmed', '2026-12-22T03:00:00.000Z', 2]);
  assert.deepEqual((await (await months('dealer1')).json()).months[0], { month: DEC, status: 'confirmed' });
});
