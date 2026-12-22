import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DashboardScreen } from '@/components/dashboard/dashboard-screen';
import { LoginScreen } from '@/components/login/login-screen';
import { SettlementScreen } from '@/components/settlement/settlement-screen';
import type { Role, View } from '@/lib/routes';
import { api } from '@/lib/api';
import { won } from '@/views/format';
import { getDashboard, getSettlement } from '../../src/server/api.ts';
import { as, MONTH, smallData } from '../fixtures.ts';

// 화면이 실제 API 함수를 부르게 한다. 가짜 응답을 손으로 적으면 API 와 어긋나도 시험이 모른다

// jsdom 에는 화면 크기가 없다. 크기를 재는 코드가 멈추지 않을 만큼만 채운다
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
Element.prototype.scrollIntoView ??= () => {};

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

const views: Record<Role, View> = {
  owner: { role: 'owner', dealerId: '', month: MONTH },
  accountant: { role: 'accountant', dealerId: '', month: MONTH },
  viewer: { role: 'viewer', dealerId: '', month: MONTH },
  dealer: { role: 'dealer', dealerId: 'd-x1', month: MONTH },
};
const roles = Object.keys(views) as Role[];

let role: Role = 'owner';
let asked: string[] = [];
let broken = false;
/** 액세스 토큰이 끝난 때. 갱신이 되면(204) 다시 열린다 */
let expired = false;
let renewal = 204;

async function answer(url: URL) {
  const headers = as(role, role === 'dealer' ? 'd-x1' : undefined);
  if (url.pathname.includes('/dashboard/')) return await getDashboard({ month: MONTH, headers }, smallData);
  const p = url.searchParams;
  return await getSettlement({ month: MONTH, format: p.get('format'), dealer: p.getAll('dealer'), pharma: p.getAll('pharma'), met: p.get('met'), q: p.get('q'), headers }, smallData);
}

beforeEach(() => {
  asked = [];
  broken = false;
  expired = false;
  renewal = 204;
  window.sessionStorage.clear();
  window.history.replaceState(null, '', `/owner/${MONTH}`);
  for (const how of ['pushState', 'replaceState'] as const) {
    const real = History.prototype[how];
    vi.spyOn(window.history, how).mockImplementation(function (this: History, ...args) {
      real.apply(window.history, args);
      listeners.forEach((fn) => fn());
    });
  }
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = new URL(config.url ?? '', 'http://localhost');
    asked.push(url.pathname + url.search);
    if (broken) throw new AxiosError('끊김');
    if (url.pathname === '/api/session') return { config, status: 401, statusText: '', headers: {}, data: { error: { message: '아이디나 비밀번호가 맞지 않습니다.' } } };
    if (url.pathname === '/api/session/refresh') {
      if (renewal === 204) expired = false;
      return { config, status: renewal, statusText: '', headers: {}, data: '' };
    }
    if (expired) return { config, status: 401, statusText: '', headers: {}, data: { error: { message: '로그인이 필요합니다.' } } };
    const { status, headers, body } = await answer(url);
    return { config, status, statusText: '', headers: { ...headers, 'x-viewer': role === 'dealer' ? 'dealer/d-x1' : role }, data: config.responseType === 'blob' ? new Blob([body]) : JSON.parse(body) };
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = async (as: Role) => {
  role = as;
  render(<SettlementScreen view={views[as]} />);
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('건'));
  await waitFor(() => expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('false'));
  return userEvent.setup();
};
const text = () => document.body.textContent ?? '';
/** 대표에게만 있고 이 역할의 응답에는 없는 금액과 이름. 화면에 나오면 샌 것이다 */
async function hiddenFrom(as: Role) {
  const all = smallData();
  const now = role;
  const body = async (r: Role) => {
    // 역할은 부르는 동안에만 바꾼다. 기다리는 사이 화면이 다른 역할로 묻지 않게 한다
    role = r;
    const asking = answer(new URL(`http://localhost/api/settlements/${MONTH}`));
    role = now;
    return (await asking).body;
  };
  const mine = await body(as);
  const rows = JSON.parse(await body('owner')).rows as Record<string, unknown>[];
  const amounts = rows.flatMap((r) => Object.values(r)).filter((v): v is number => typeof v === 'number' && v > 1000);
  const names = [...all.dealers.map((d) => d.name), ...all.prescriptions.map((p) => p.hospital)];
  return [...new Set([...amounts.filter((n) => !new RegExp(`\\b${n}\\b`).test(mine)).map((n) => won(n)), ...names.filter((n) => !mine.includes(n))])];
}

test.each(roles)('정산 내역 화면: %s 에게 숨긴 금액과 이름이 없다(상세 창까지)', async (as) => {
  const user = await open(as);
  const hidden = await hiddenFrom(as);
  if (as !== 'owner') expect(hidden.length).toBeGreaterThan(2);
  for (const value of hidden) expect(text()).not.toContain(value);
  await user.click(screen.getAllByRole('button', { name: /합계.*상세 보기/ })[0]!);
  expect(await screen.findByRole('dialog')).toBeTruthy();
  for (const value of hidden) expect(text()).not.toContain(value);
});

test.each(roles)('대시보드 화면: %s 에게 숨긴 금액과 이름이 없다', async (as) => {
  role = as;
  render(<DashboardScreen view={{ ...views[as], tab: 'dashboard' }} />);
  // 응답이 그려진 뒤에 본다. 빈 화면에는 숨긴 값이 없는 것이 당연하다
  await waitFor(() => expect(text()).toMatch(/[1-9][\d,]*원/));
  await waitFor(() => expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('false'));
  const hidden = await hiddenFrom(as);
  if (as !== 'owner') expect(hidden.length).toBeGreaterThan(2);
  for (const value of hidden) expect(text()).not.toContain(value);
});

test('대표에게는 손으로 계산한 회사 수익이 보인다', async () => {
  await open('owner');
  expect(text()).toContain('90,000');
  expect(text()).toContain('46,681');
  expect(text()).not.toContain('유령의원');
});

test('검색: 치는 동안에는 요청하지 않고, 이름을 골라야 한 번 찾는다', async () => {
  const user = await open('owner');
  const before = asked.length;
  await user.type(screen.getByRole('combobox'), '홍길');
  const option = await screen.findByRole('option', { name: /홍길동/ });
  expect(asked.length).toBe(before);
  expect(window.location.search).toBe('');
  await user.click(option);
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('2건'));
  expect(asked.length).toBe(before + 1);
  expect(decodeURIComponent(window.location.search)).toBe('?q=홍길동');
  expect(text()).toContain('「홍길동」 검색');
  await user.click(screen.getByRole('button', { name: '초기화' }));
  await waitFor(() => expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('3건'));
  expect(window.location.search).toBe('');
});

test('검색: 맞는 이름이 없으면 알리고 목록은 그대로다', async () => {
  const user = await open('owner');
  await user.type(screen.getByRole('combobox'), '없는이름{Enter}');
  expect(await screen.findByText('맞는 이름이 없습니다')).toBeTruthy();
  expect(window.location.search).toBe('');
});

test('건네받은 주소의 조건으로 열린다', async () => {
  window.history.replaceState(null, '', `/owner/${MONTH}?dealer=d-x2`);
  await open('owner');
  expect(screen.getByRole('heading', { level: 2 }).textContent).toContain('1건');
  expect(within(screen.getByRole('table')).queryByText('홍길동')).toBeNull();
});

test('끊기면 오류와 「다시 시도」가 보이고, 누르면 돌아온다', async () => {
  broken = true;
  role = 'owner';
  render(<SettlementScreen view={views.owner} />);
  const retry = await screen.findByRole('button', { name: '다시 시도' });
  expect(text()).not.toContain('90,000');
  broken = false;
  await userEvent.setup().click(retry);
  await waitFor(() => expect(text()).toContain('90,000'));
});

const refreshes = () => asked.filter((a) => a === '/api/session/refresh').length;
const search = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByRole('combobox'), '홍길동');
  await user.keyboard('{Enter}');
};

test('쓰는 중에 액세스 토큰이 끝나도 한 번 갱신하고 이어서 보인다', async () => {
  const user = await open('owner');
  expired = true;
  await search(user);
  await waitFor(() => expect(refreshes()).toBe(1));
  await waitFor(() => expect(within(screen.getByRole('table')).queryByText('임꺽정')).toBeNull());
  expect(text()).toContain('90,000');
  expect(refreshes()).toBe(1);
  expect(window.sessionStorage.getItem('settlement-left')).toBeNull();
});

test.each([[401, '1'], [503, null]])('갱신이 %i 로 안 되면 남은 금액을 비우고 끝없이 묻지 않는다', async (status, left) => {
  // jsdom 은 다른 화면으로 가지 못하고 console.error 만 부른다
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const user = await open('owner');
  expect(text()).toContain('90,000');
  expired = true;
  renewal = status;
  await search(user);
  await screen.findByRole('button', { name: '다시 시도' });
  for (const amount of ['90,000', '46,681', '270,000']) expect(text()).not.toContain(amount);
  expect(refreshes()).toBe(1);
  // 로그인이 끝난 때만 로그인 화면으로 보낸다. 서버가 잠깐 안 되는 것이면 그 자리에서 다시 시도한다
  expect(window.sessionStorage.getItem('settlement-left')).toBe(left);
});

test('엑셀을 잇달아 눌러도 한 번만 받는다', async () => {
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const user = await open('owner');
  const excel = screen.getByRole('button', { name: /엑셀/ });
  await Promise.all([user.click(excel), user.click(excel), user.click(excel)]);
  expect(asked.filter((a) => a.includes('format=csv')).length).toBe(1);
});

test('로그인: 틀리면 API 의 문장을 보이고 다시 누를 수 있다', async () => {
  const user = userEvent.setup();
  render(<LoginScreen />);
  await user.type(screen.getByLabelText(/아이디/), 'owner');
  await user.type(screen.getByLabelText(/비밀번호/), 'x');
  await user.click(screen.getByRole('button', { name: '로그인' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('맞지 않습니다'));
  expect(screen.getByRole('button', { name: '로그인' }).hasAttribute('disabled')).toBe(false);
});
