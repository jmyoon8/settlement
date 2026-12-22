import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { InternalAxiosRequestConfig } from 'axios';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { MonthPicker } from '@/components/common/month-picker';
import { AppHeader } from '@/components/layout/app-header';
import { PrescriptionScreen } from '@/components/prescription/prescription-screen';
import { forgetPrescriptions } from '@/components/prescription/use-prescriptions';
import { api } from '@/lib/api';
import { answer } from '../../src/server/answer.ts';
import { editPrescription, getPrescriptions, postPrescription, postPrescriptions } from '../../src/server/prescriptions.ts';
import { confirm, listMonths } from '../../src/server/store.ts';
import type { openDb as OpenDb } from '../db.ts';
import { accountOf, MONTH, smallData } from '../fixtures.ts';

// 처방 담당의 화면. 요청 번호, 판, 확정은 DB 가 지키므로 답을 손으로 적지 않고 실제 API 함수가 시험용 DB 로 답하게 한다

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.scrollTo ??= () => {};

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search, () => '')),
  usePathname: () => window.location.pathname,
}));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} />, useLinkStatus: () => ({ pending: false }) }));

const DEC = '2026-12';
const NOW = new Date('2026-12-22T03:00:00Z');
const me = accountOf('prescriber');
const quiet = () => {};
let db: Awaited<ReturnType<typeof OpenDb>>;

beforeAll(async () => {
  // npm test 는 node 시험에만 환경 변수 파일을 준다. CI 에는 파일이 없고 변수가 이미 있다
  try {
    process.loadEnvFile('.env.local');
  } catch {}
  // vite 를 거치면 import.meta.url 이 http 주소가 되어 표를 만드는 파일을 찾지 못한다. Node 가 바로 읽게 한다
  const { openDb } = createRequire(join(process.cwd(), 'package.json'))('./tests/db.ts') as { openDb: typeof OpenDb };
  db = await openDb(smallData());
});
afterAll(() => db.drop());

type Sent = { method: string; url: string; body: Record<string, unknown> };
let sent: Sent[] = [];
/** 서버는 일을 마쳤는데 답만 잃어버리게 한다 */
let loseReply = false;
/** 답을 잠깐 붙잡아 둔다 */
let hold: Promise<void> | null = null;
const writes = () => sent.filter((s) => s.method !== 'get');

beforeEach(async () => {
  await db.pool.query('DELETE FROM prescriptions WHERE month = $1', [DEC]);
  sent = [];
  loseReply = false;
  hold = null;
  forgetPrescriptions();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, '', `/prescriber/${DEC}`);
  const real = History.prototype.pushState;
  vi.spyOn(window.history, 'pushState').mockImplementation((...args) => {
    real.apply(window.history, args);
    listeners.forEach((fn) => fn());
  });
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const { method = 'get', url = '' } = config;
    const [, , kind, month = '', id = ''] = url.split('/');
    const body = config.data === undefined ? {} : JSON.parse(String(config.data));
    sent.push({ method, url, body });
    const res = await answer(quiet, async () => {
      if (kind === 'months') return { status: 200, headers: { 'x-viewer': 'prescriber' }, body: JSON.stringify({ months: await listMonths(db.pool) }) };
      if (id === 'bulk') return postPrescriptions(month, body, me, NOW, db.pool);
      if (method === 'post') return postPrescription(month, body, me, NOW, db.pool);
      if (method === 'put') return editPrescription(month, decodeURIComponent(id), body, me, db.pool);
      return getPrescriptions(month, me, db.pool);
    });
    if (method !== 'get') {
      await hold;
      if (loseReply) throw new Error('답이 끊겼다');
    }
    return { config, status: res.status, statusText: '', headers: res.headers, data: JSON.parse(res.body) };
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const stored = async (month = DEC) => JSON.parse((await getPrescriptions(month, me, db.pool)).body).prescriptions as { id: string; hospital: string; amount: number; verified: boolean; version: number }[];
const put = (over: object = {}, month = DEC) => postPrescription(month, { dealerId: 'd-x1', pharmaId: 'p-a', hospital: '하늘의원', amount: 1_000_000, verified: false, requestId: randomUUID(), ...over }, me, NOW, db.pool);

const show = async (month = DEC, search = '') => {
  window.history.replaceState(null, '', `/prescriber/${month}${search}`);
  render(<PrescriptionScreen view={{ role: 'prescriber', dealerId: '', month }} />);
  await waitFor(() => expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('false'));
  return userEvent.setup();
};
// 창이 열려 있으면 뒤의 목록은 화면 낭독기에서 가려져 hidden 으로 찾는다
const heading = () => within(screen.getByRole('region', { name: '처방 목록', hidden: true })).getByRole('heading', { level: 2, hidden: true }).textContent;
const count = (text: string) => waitFor(() => expect(heading()).toContain(text));
const box = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const text = () => document.body.textContent ?? '';
const noteOf = (name: string) => document.getElementById(box(name).getAttribute('aria-describedby') ?? '')?.textContent;
const openNew = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: '처방 등록' }));
  await screen.findByRole('dialog', { name: '처방 등록' });
};
const openFirst = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(within(screen.getByRole('table')).getAllByRole('button', { name: /수정$/ })[0]!);
  await screen.findByRole('dialog', { name: '처방 수정' });
};
const fill = async (user: ReturnType<typeof userEvent.setup>, hospital = '새길의원', amount = '1200000') => {
  await user.click(box('딜러'));
  await user.keyboard('ㅎㄱㄷ{Enter}{Enter}');
  await user.keyboard('알파{Enter}{Enter}');
  await user.keyboard(`${hospital}{Enter}${amount}`);
};
const save = () => screen.getByRole('button', { name: '저장' });

test('넣기: 키보드만으로 빈 달에 첫 처방을 넣는다. 치는 동안 쉼표가 보인다', async () => {
  const user = await show();
  expect(text()).toContain('해당 월에 등록한 처방이 없습니다');
  await openNew(user);
  await fill(user);
  expect(box('처방 금액').value).toBe('1,200,000');
  await user.keyboard('{Enter}');
  await count('1건');
  expect(writes().map(({ method, body }) => [method, { ...body, requestId: typeof body.requestId }])).toEqual([
    ['post', { dealerId: 'd-x1', pharmaId: 'p-a', hospital: '새길의원', amount: 1_200_000, verified: false, requestId: 'string' }],
  ]);
  const row = within(screen.getByRole('table', { hidden: true })).getAllByRole('row', { hidden: true })[1]!;
  for (const cell of ['홍길동', '알파제약', '새길의원', '1,200,000원', '미확인']) expect(row.textContent).toContain(cell);
});

test('연달아 넣기: 딜러와 제약사는 남고, 거래처와 금액은 비고, 초점은 거래처로 간다. 요청 번호는 새것이다', async () => {
  const user = await show();
  await openNew(user);
  await fill(user);
  await user.keyboard('{Enter}');
  await screen.findByText(/이번에 1건/);
  expect(['딜러', '제약사', '거래처', '처방 금액'].map((name) => box(name).value)).toEqual(['홍길동', '알파제약', '', '']);
  expect(document.activeElement).toBe(box('거래처'));
  await user.keyboard('바다약국{Enter}30000{Enter}');
  await screen.findByText(/이번에 2건/);
  const [first, second] = writes();
  expect(first!.body.requestId).not.toBe(second!.body.requestId);
  expect((await stored()).map((p) => p.hospital).sort()).toEqual(['바다약국', '새길의원']);
  // 다 저장했으면 묻지 않고 닫힌다
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('거래처: 이 달과 앞달의 이름을 제안하고, 고르지 않으면 친 이름 그대로다', async () => {
  const user = await show();
  await openNew(user);
  await user.click(box('거래처'));
  await user.keyboard('ㅎㄴ');
  await screen.findByRole('option', { name: '하늘의원' });
  await user.keyboard('{ArrowDown}{Enter}');
  expect(box('거래처').value).toBe('하늘의원');
  await user.clear(box('거래처'));
  await user.keyboard('하늘{Enter}');
  expect(box('거래처').value).toBe('하늘');
  expect(document.activeElement).toBe(box('처방 금액'));
});

test('두 번 누르기: 답이 오기 전에 여러 번 눌러도 한 번만 보낸다', async () => {
  let release = quiet;
  hold = new Promise((r) => (release = r));
  const user = await show();
  await openNew(user);
  await fill(user);
  await user.dblClick(save());
  await user.keyboard('{Enter}');
  expect(writes().length).toBe(1);
  release();
  await screen.findByText(/이번에 1건/);
  expect([writes().length, (await stored()).length]).toEqual([1, 1]);
});

test('답이 끊겨 다시 보내면 같은 요청 번호이고 처방은 하나다', async () => {
  const user = await show();
  await openNew(user);
  await fill(user);
  loseReply = true;
  await user.click(save());
  expect((await screen.findByRole('alert')).textContent).toContain('저장되었는지 확인하지 못했습니다');
  expect(box('거래처').value).toBe('새길의원');
  loseReply = false;
  await user.click(save());
  await screen.findByText(/이번에 1건/);
  const [first, second] = writes();
  expect(second!.body).toEqual(first!.body);
  expect((await stored()).length).toBe(1);
});

test('고치기: 그 줄의 값으로 열리고, 저장하면 닫히며 목록이 바뀐다', async () => {
  await put();
  const user = await show();
  await openFirst(user);
  expect(['딜러', '제약사', '거래처', '처방 금액'].map((name) => box(name).value)).toEqual(['홍길동', '알파제약', '하늘의원', '1,000,000']);
  await user.click(screen.getByRole('checkbox', { name: '확인을 마친 처방' }));
  await user.click(save());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(within(screen.getByRole('table')).queryByText('미확인')).toBeNull());
  expect(await stored()).toMatchObject([{ amount: 1_000_000, verified: true, version: 2 }]);
});

test('고치기: 답이 끊겨 다시 보내면 겹친 수정이 아니라 저장된 것으로 안다', async () => {
  await put();
  const user = await show();
  await openFirst(user);
  await user.clear(box('처방 금액'));
  await user.keyboard('2000000');
  loseReply = true;
  await user.click(save());
  await screen.findByRole('alert');
  loseReply = false;
  await user.click(save());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await stored()).toMatchObject([{ amount: 2_000_000, version: 2 }]);
});

test('겹친 수정: 치던 값이 남고 저장된 값을 함께 보이며, 다시 저장하면 최신 판으로 보낸다', async () => {
  await put();
  const user = await show();
  await openFirst(user);
  const [before] = await stored();
  await editPrescription(DEC, before!.id, { dealerId: 'd-x1', pharmaId: 'p-a', hospital: '바다약국', amount: 5_000_000, verified: false, version: 1 }, me, db.pool);
  await user.clear(box('처방 금액'));
  await user.keyboard('7000000{Enter}');
  expect((await screen.findByRole('alert')).textContent).toContain('다른 사용자가 먼저 수정한 처방입니다');
  expect([box('거래처').value, box('처방 금액').value]).toEqual(['하늘의원', '7,000,000']);
  expect([noteOf('거래처'), noteOf('처방 금액'), noteOf('딜러')]).toEqual(['저장된 값: 바다약국', '저장된 값: 5,000,000원', '']);
  // 남의 값으로 바꿀지는 사람이 정한다
  expect(await stored()).toMatchObject([{ hospital: '바다약국', amount: 5_000_000, version: 2 }]);
  await user.click(save());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(writes().map(({ body }) => body.version)).toEqual([1, 2]);
  expect(await stored()).toMatchObject([{ hospital: '하늘의원', amount: 7_000_000, version: 3 }]);
});

test('겹친 수정: 「저장된 값 불러오기」는 치던 값을 저장된 것으로 바꾸고, 그대로 닫을 수 있다', async () => {
  await put();
  const user = await show();
  await openFirst(user);
  const [before] = await stored();
  await editPrescription(DEC, before!.id, { dealerId: 'd-x1', pharmaId: 'p-a', hospital: '바다약국', amount: 5_000_000, verified: true, version: 1 }, me, db.pool);
  await user.clear(box('처방 금액'));
  await user.keyboard('7000000{Enter}');
  await user.click(await screen.findByRole('button', { name: '저장된 값 불러오기' }));
  expect([box('거래처').value, box('처방 금액').value, screen.getByRole<HTMLInputElement>('checkbox').checked]).toEqual(['바다약국', '5,000,000', true]);
  await user.click(screen.getByRole('button', { name: '닫기' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('칸 오류: 서버가 준 문장이 그 칸 아래에 있고 초점이 그 칸으로 간다. 고치면 사라진다', async () => {
  const user = await show();
  await openNew(user);
  // 소수를 125 원으로 바꿔 보내지 않는다
  await fill(user, '새길의원', '12.5');
  expect(box('처방 금액').value).toBe('12.5');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(noteOf('처방 금액')).toBe('처방 금액은 천억 원을 넘지 않는 원 단위 정수로 입력해 주십시오.'));
  expect([document.activeElement, box('처방 금액').getAttribute('aria-invalid')]).toEqual([box('처방 금액'), 'true']);
  await user.clear(box('처방 금액'));
  expect(noteOf('처방 금액')).toBe('');
  // 빈 금액은 0원이 아니다
  await user.keyboard('{Enter}');
  await waitFor(() => expect(noteOf('처방 금액')).not.toBe(''));
  await user.keyboard('1');
  await user.clear(box('거래처'));
  await user.click(save());
  await waitFor(() => expect(noteOf('거래처')).toBe('거래처 이름을 백 자 이내로 입력해 주십시오.'));
  expect(await stored()).toEqual([]);
});

test('칸 오류: 거래하지 않는 짝은 제약사 아래에 알리고, 까닭(수수료율)은 말하지 않는다', async () => {
  const user = await show();
  await openNew(user);
  await user.click(box('딜러'));
  await user.keyboard('임꺽정{Enter}{Enter}베타{Enter}{Enter}새길의원{Enter}1000{Enter}');
  await waitFor(() => expect(noteOf('제약사')).toContain('선택한 딜러와 제약사로는 처방을 저장할 수 없습니다'));
  expect(text()).not.toMatch(/율|계약/);
});

test('닫기: 저장하지 않은 내용이 있으면 묻고, 계속하면 그대로 남는다', async () => {
  const user = await show();
  await openNew(user);
  await user.click(box('거래처'));
  await user.keyboard('새길의원{Enter}{Escape}');
  const ask = await screen.findByRole('alertdialog');
  await user.click(within(ask).getByRole('button', { name: '계속 입력' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(box('거래처').value).toBe('새길의원');
  await user.click(screen.getByRole('button', { name: '닫기' }));
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '저장하지 않고 닫기' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(writes()).toEqual([]);
  await openNew(user);
  expect(box('거래처').value).toBe('');
});

test('Escape 는 고른 딜러를 지우지 않는다', async () => {
  const user = await show();
  await openNew(user);
  await user.click(box('딜러'));
  await user.keyboard('홍길동{Enter}{Escape}');
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '계속 입력' }));
  expect(box('딜러').value).toBe('홍길동');
});

test('확정한 달: 읽기만 되고 까닭을 알린다', async () => {
  await put({ verified: true, amount: 2_000_000 }, '2026-09');
  await confirm('2026-09', NOW, db.pool);
  await show('2026-09');
  await count('1건');
  expect(text()).toContain('12월 22일에 확정된 달입니다. 처방을 등록하거나 수정할 수 없습니다.');
  expect(text()).toContain('하늘의원');
  expect(screen.queryByRole('button', { name: /처방 등록|수정/ })).toBeNull();
});

test('입력하는 사이에 확정되면: 저장되지 않았다고 알리고 읽기만 되는 목록으로 바꾼다', async () => {
  await put({ verified: true, amount: 2_000_000 }, '2026-08');
  const user = await show('2026-08');
  await openNew(user);
  await fill(user);
  await confirm('2026-08', NOW, db.pool);
  await user.keyboard('{Enter}');
  expect((await screen.findByRole('alert')).textContent).toContain('방금 입력한 처방(새길의원 1,200,000원)은 저장되지 않았습니다');
  await waitFor(() => expect(text()).toContain('12월 22일에 확정된 달입니다'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: /처방 등록|수정/ })).toBeNull();
  expect((await stored('2026-08')).length).toBe(1);
});

test('찾기: 미확인만 보기와 이름 검색은 주소에 남고, 초기화하면 돌아온다', async () => {
  const user = await show(MONTH);
  await count('4건');
  await user.click(screen.getByRole('button', { name: /미확인만 보기/ }));
  await count('4건 중 1건');
  expect(within(screen.getByRole('table')).getByText('유령의원')).toBeTruthy();
  expect(window.location.search).toBe('?verified=no');
  await user.click(screen.getByRole('button', { name: '초기화' }));
  await count('4건');
  await user.type(screen.getByRole('combobox', { name: /검색/ }), 'ㅂㄷ{Enter}');
  await count('4건 중 1건');
  expect(within(screen.getByRole('table')).getByText('바다약국')).toBeTruthy();
});

test('수수료율과 정산 금액은 화면 어디에도 없다', async () => {
  const user = await show(MONTH);
  // 600,001 은 홍길동의 처방 금액이다. 그려진 것을 먼저 본다
  expect(text()).toContain('600,001원');
  await openFirst(user);
  expect(text()).not.toMatch(/수수료|지급액|지급 기준|회사 수익|받을 금액|율/);
  // fixtures.ts 에서 손으로 계산한 율과 정산 금액
  for (const hidden of ['45%', '30%', '33.33%', '270,000', '180,000', '180,001', '133,320', '90,000', '46,681']) expect(text()).not.toContain(hidden);
  expect(sent.some(({ url }) => /settlements|dashboard/.test(url))).toBe(false);
});

test('불러오지 못하면 알리고, 다시 시도하면 열린다', async () => {
  const real = api.defaults.adapter!;
  api.defaults.adapter = async () => {
    throw new Error('끊김');
  };
  render(<PrescriptionScreen view={{ role: 'prescriber', dealerId: '', month: MONTH }} />);
  expect((await screen.findByRole('alert')).textContent).toContain('처방을 불러오지 못했습니다');
  api.defaults.adapter = real;
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  await count('4건');
});

test('달 고르기: 처방 담당은 자료가 없는 이번 달까지 고르고, 다른 역할은 그대로다', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-31T16:00:00Z') });
  try {
    render(<MonthPicker view={{ role: 'prescriber', dealerId: '', month: '2027-01' }} />);
    // 한국은 이미 2월이다. 처방이 없던 12월도 건너뛰지 않는다
    expect((await screen.findByRole('link', { name: '다음 달' })).getAttribute('href')).toBe('/prescriber/2027-02');
    expect(screen.getByRole('link', { name: '이전 달' }).getAttribute('href')).toBe('/prescriber/2026-12');
  } finally {
    vi.useRealTimers();
  }
});

test('머리줄: 이름, 글자 크기, 로그아웃만 있고 정산 탭과 알림은 없다', () => {
  render(<AppHeader />);
  expect(screen.getByText('처방 담당')).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['글자 크게글자 작게', '로그아웃']);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([`/prescriber/${DEC}`]);
});

// 엑셀 붙여 넣기

type Bulk = { items: { requestId: string; hospital: string }[] };
const bulkOf = (at: number) => (writes()[at]!.body as Bulk).items;
const area = () => screen.getByLabelText<HTMLTextAreaElement>('엑셀에서 복사한 표');
const paste = async (user: ReturnType<typeof userEvent.setup>, ...lines: string[]) => {
  if (!screen.queryByRole('dialog')) {
    await user.click(screen.getByRole('button', { name: '엑셀 붙여 넣기' }));
    await screen.findByRole('dialog', { name: '엑셀 붙여 넣기' });
  }
  await user.clear(area());
  await user.click(area());
  await user.paste(lines.join('\n'));
};
const row = (hospital: string, { dealer = '홍길동', pharma = '알파제약', amount = '1,200,000', verified = '확인' } = {}) => [dealer, pharma, hospital, amount, verified].join('\t');
const HEAD = '딜러\t제약사\t거래처\t처방 금액\t확인 여부';
const tableText = (name: RegExp) => screen.getByRole('table', { name }).textContent ?? '';
const press = (name: string | RegExp) => screen.getByRole('button', { name });

test('붙여 넣기: 저장 전에 미리 보고, 틀린 줄은 몇째 줄이 왜 틀렸는지 알리고, 맞는 줄만 저장한다', async () => {
  const user = await show();
  await paste(user, HEAD, row('새길의원'), row('바다약국', { dealer: '홍길똥' }), row('큰산의원', { amount: '12.5' }), row('하늘의원', { verified: '' }));
  expect(writes()).toEqual([]);
  expect(tableText(/^고칠 줄 2줄/)).toContain('3번째 줄: 등록된 딜러가 아닙니다');
  expect(tableText(/^고칠 줄 2줄/)).toContain('4번째 줄: 처방 금액은 천억 원을 넘지 않는 원 단위 정수로');
  expect(tableText(/^저장할 처방 2건/)).toMatch(/2홍길동알파제약새길의원1,200,000원확인5홍길동알파제약하늘의원1,200,000원미확인/);
  await user.click(press('맞는 2건만 저장'));
  const done = await screen.findByText('2건을 저장했습니다. 2줄은 저장하지 않았습니다');
  expect(document.activeElement).toBe(done);
  expect(bulkOf(0).map((i) => i.hospital)).toEqual(['새길의원', '하늘의원']);
  expect((await stored()).map((p) => [p.hospital, p.verified]).sort()).toEqual([['새길의원', true], ['하늘의원', false]]);
  await count('2건');

  // 고치러 돌아가면 저장된 줄은 없다. 또 보내지 않는다
  await user.click(press('저장하지 않은 2줄 고치기'));
  expect(document.activeElement).toBe(area());
  expect(area().value).toBe([row('바다약국', { dealer: '홍길똥' }), row('큰산의원', { amount: '12.5' })].join('\n'));
  await paste(user, row('바다약국'), row('큰산의원', { amount: '125' }));
  await user.click(press('2건 저장'));
  await screen.findByText('2건을 저장했습니다');
  expect(bulkOf(1).map((i) => i.hospital)).toEqual(['바다약국', '큰산의원']);
  expect((await stored()).length).toBe(4);
  // 다 저장했으면 묻지 않고 닫힌다
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('붙여 넣기: 서버가 거절한 줄은 까닭과 함께 남고, 고친 줄만 다시 보낸다. 수수료율은 말하지 않는다', async () => {
  const user = await show();
  const refused = row('바다약국', { dealer: '임꺽정', pharma: '베타약품' });
  await paste(user, row('새길의원'), refused);
  await user.click(press('2건 저장'));
  await screen.findByText('1건을 저장했습니다. 1줄은 저장하지 않았습니다');
  expect(tableText(/^저장하지 않은 줄 1줄/)).toContain('2번째 줄: 선택한 딜러와 제약사로는 처방을 저장할 수 없습니다');
  await user.click(press('저장하지 않은 1줄 고치기'));
  expect([area().value, tableText(/^고칠 줄 1줄/).includes('1번째 줄: 선택한 딜러와 제약사로는')]).toEqual([refused, true]);
  // 고치지 않은 줄은 보내지 않는다
  await user.click(press('저장'));
  expect(writes().length).toBe(1);
  await paste(user, row('바다약국', { dealer: '임꺽정' }));
  await user.click(press('1건 저장'));
  await screen.findByText('1건을 저장했습니다');
  expect((await stored()).length).toBe(2);
  expect(text()).not.toMatch(/율|계약/);
});

test('붙여 넣기: 답이 끊기면 글을 잠그고, 다시 보내도 같은 번호라 처방은 한 번만 들어간다', async () => {
  const user = await show();
  await paste(user, row('새길의원'), row('바다약국'));
  loseReply = true;
  await user.click(press('2건 저장'));
  expect((await screen.findByRole('alert')).textContent).toContain('저장되었는지 확인하지 못했습니다');
  // 글을 바꾸면 이미 저장된 줄이 새 번호로 또 들어간다
  expect(area().readOnly).toBe(true);
  loseReply = false;
  await user.click(press('2건 저장'));
  await screen.findByText('2건을 저장했습니다');
  expect(bulkOf(1)).toEqual(bulkOf(0));
  expect(new Set(bulkOf(0).map((i) => i.requestId)).size).toBe(2);
  expect((await stored()).length).toBe(2);
});

test('붙여 넣기: 답이 오기 전에 여러 번 눌러도 한 번만 보낸다', async () => {
  let release = quiet;
  hold = new Promise((r) => (release = r));
  const user = await show();
  await paste(user, row('새길의원'));
  await user.dblClick(press('1건 저장'));
  expect(writes().length).toBe(1);
  release();
  await screen.findByText('1건을 저장했습니다');
  expect((await stored()).length).toBe(1);
});

test('붙여 넣기: 이미 같은 처방이 있던 줄을 알린다', async () => {
  await put({ amount: 1_200_000, verified: true });
  const user = await show();
  await paste(user, row('새길의원'), row('하늘의원'));
  await user.click(press('2건 저장'));
  await screen.findByText('2건을 저장했습니다');
  expect(tableText(/^같은 처방이 또 있는 줄 1줄/)).toMatch(/2홍길동알파제약하늘의원/);
  expect((await stored()).length).toBe(3);
});

test('붙여 넣기: 500건을 넘으면 보내지 않고 나누라고 알린다', async () => {
  const user = await show();
  await paste(user);
  fireEvent.change(area(), { target: { value: Array.from({ length: 501 }, (_, i) => row(`의원${i}`)).join('\n') } });
  expect(text()).toContain('한 번에 500건까지 저장할 수 있습니다. 지금 501건');
  await user.click(press('저장'));
  expect(writes()).toEqual([]);
});

test('붙여 넣기: 붙여 넣는 사이에 확정되면 저장되지 않았다고 알리고, 확정한 달에는 단추가 없다', async () => {
  await put({ verified: true, amount: 2_000_000 }, '2026-07');
  const user = await show('2026-07');
  await paste(user, row('새길의원'), row('바다약국'));
  await confirm('2026-07', NOW, db.pool);
  await user.click(press('2건 저장'));
  expect((await screen.findByRole('alert')).textContent).toContain('붙여 넣은 처방 2건은 저장되지 않았습니다');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: /처방 등록|엑셀 붙여 넣기/ })).toBeNull();
  expect((await stored('2026-07')).length).toBe(1);
});

test('한 건 등록: 같은 처방이 이미 있으면 저장했다고 하면서 함께 알린다', async () => {
  await put({ amount: 1_200_000 });
  const user = await show();
  await openNew(user);
  await fill(user, '하늘의원');
  await user.keyboard('{Enter}');
  await screen.findByText(/이번에 1건/);
  expect(text()).toContain('모두 같은 처방이 이 달에 또 있습니다');
  await user.keyboard('바다약국{Enter}30000{Enter}');
  await screen.findByText(/이번에 2건/);
  expect(text()).not.toContain('모두 같은 처방이 이 달에 또 있습니다');
});

// 브라우저 뒤로 가기

const back = () => act(async () => {
  const gone = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
  window.history.back();
  await gone;
});
/** 창이 넣은 방문 기록이 빠졌는지. 표시해 둔 기록으로 돌아와 있어야 한다 */
const mark = () => window.history.replaceState('목록', '', window.location.href);
const atList = () => waitFor(() => expect(window.history.state).toBe('목록'));

test('뒤로 가기: 적은 것이 있으면 닫기와 같이 묻고, 계속하면 남고, 또 뒤로 가도 묻는다', async () => {
  const user = await show();
  mark();
  await openNew(user);
  await user.click(box('거래처'));
  await user.keyboard('새길의원{Enter}');
  await back();
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '계속 입력' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(box('거래처').value).toBe('새길의원');
  await back();
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '저장하지 않고 닫기' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await atList();
});

test('뒤로 가기: 적은 것이 없으면 창만 닫히고, 닫기로 닫아도 방문 기록이 남지 않는다. 붙여 넣기 창도 같다', async () => {
  const user = await show();
  mark();
  await openNew(user);
  await back();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await atList();
  await openNew(user);
  await user.click(press('닫기'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await atList();
  await paste(user, row('새길의원'));
  await back();
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: '계속 입력' }));
  expect(area().value).toBe(row('새길의원'));
});

test('칸 너비: 정산 표와 따로 저장하고, 확정한 달에서도 같은 너비로 보인다', async () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1600);
  await put({ verified: true, amount: 2_000_000 }, '2026-06');
  await show('2026-06');
  const cols = () => [...document.querySelectorAll('col')].map((col) => Math.round((parseFloat(col.style.width) / 100) * 1600));
  const before = cols();
  fireEvent.keyDown(screen.getByRole('separator', { name: '거래처 칸 너비' }), { key: 'ArrowRight' });
  const after = cols();
  expect(after.map((w, i) => w - before[i]!)).toEqual([0, 0, 8, -8, 0, 0]);
  expect(Object.keys(window.localStorage)).toEqual(['settlement-columns:prescriptions:prescriber']);
  cleanup();
  await confirm('2026-06', NOW, db.pool);
  await show('2026-06');
  expect(cols()).toEqual(after);
});
