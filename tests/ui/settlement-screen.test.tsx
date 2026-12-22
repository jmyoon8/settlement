import type { InternalAxiosRequestConfig } from 'axios';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Pager } from '@/components/settlement/pager';
import { SettlementScreen } from '@/components/settlement/settlement-screen';
import { SettlementTable } from '@/components/settlement/settlement-table';
import { api } from '@/lib/api';
import type { Settlement } from '@/lib/settlement-api';
import { sortRows } from '@/lib/sort';
import type { Dataset } from '../../src/domain/types.ts';
import { getSettlement } from '../../src/server/api.ts';
import { as, MONTH, rx, smallData } from '../fixtures.ts';

// 주소의 조건이 바뀌는 동안의 정산 내역 화면. 자료는 실제 API 함수가 준 것이다

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
Element.prototype.scrollIntoView ??= () => {};
vi.mock('@/lib/sort', async (real) => {
  const sort = await real<typeof import('@/lib/sort')>();
  return { ...sort, sortRows: vi.fn(sort.sortRows) };
});

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search, () => '')),
  usePathname: () => window.location.pathname,
}));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} />, useLinkStatus: () => ({ pending: false }) }));

let broken = false;
beforeEach(() => {
  broken = false;
  window.sessionStorage.clear();
  window.history.replaceState(null, '', `/owner/${MONTH}`);
  for (const how of ['pushState', 'replaceState'] as const) {
    const real = History.prototype[how];
    vi.spyOn(window.history, how).mockImplementation(function (this: History, ...args) {
      real.apply(window.history, args);
      tell();
    });
  }
  window.addEventListener('popstate', tell);
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const p = new URL(config.url ?? '', 'http://localhost').searchParams;
    const { status, headers, body } = await getSettlement({ month: MONTH, dealer: p.getAll('dealer'), pharma: p.getAll('pharma'), met: p.get('met'), q: p.get('q'), headers: as('owner') }, smallData);
    return { config, status: broken ? 500 : status, statusText: '', headers: { ...headers, 'x-viewer': 'owner' }, data: broken ? {} : JSON.parse(body) };
  };
});
afterEach(() => {
  window.removeEventListener('popstate', tell);
  cleanup();
  vi.restoreAllMocks();
});

// 창이나 후보가 열려 있으면 뒤의 목록은 화면 낭독기에서 가려져 hidden 으로 찾는다
const count = (n: number) => waitFor(() => expect(within(screen.getByRole('region', { name: '정산 줄', hidden: true })).getByRole('heading', { level: 2, hidden: true }).textContent).toContain(`${n}건`));
const open = async (n: number, search = '') => {
  window.history.replaceState(null, '', `/owner/${MONTH}${search}`);
  render(<SettlementScreen view={{ role: 'owner', dealerId: '', month: MONTH }} />);
  await count(n);
  return userEvent.setup();
};
const go = (search: string) => act(async () => window.history.pushState(null, '', `/owner/${MONTH}${search}`));
const back = () => act(async () => {
  const done = new Promise((r) => window.addEventListener('popstate', r, { once: true }));
  window.history.back();
  await done;
});
const box = () => screen.getByRole<HTMLInputElement>('combobox');

test('상세 창: 연 채로 뒤로 가서 줄의 차례가 바뀌어도 열었던 정산이 보인다', async () => {
  const user = await open(3);
  await go('?dealer=d-x1');
  await count(2);
  // 이름순이라 딜러를 거르면 첫 줄이고, 풀면 임꺽정 다음 줄이다
  await user.click(within(screen.getByRole('table')).getByRole('button', { name: '홍길동 알파제약 상세 보기' }));
  await screen.findByRole('dialog');
  await back();
  await count(3);
  // 180,000 은 홍길동의 지급액이다(fixtures.ts 의 손계산)
  expect(screen.getByRole('dialog').textContent).toContain('홍길동');
  expect(screen.getByRole('dialog').textContent).toContain('180,000');
});

test('상세 창: 보던 정산이 목록에서 없어지면 닫히고, 다시 나와도 저절로 열리지 않는다', async () => {
  const user = await open(3);
  await user.click(within(screen.getByRole('table')).getByRole('button', { name: '홍길동 알파제약 상세 보기' }));
  await screen.findByRole('dialog');
  await go('?dealer=d-x2');
  await count(1);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await back();
  await count(3);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('모르는 딜러가 든 주소: 「초기화」로 조건을 지우면 목록이 열린다', async () => {
  window.history.replaceState(null, '', `/owner/${MONTH}?dealer=d-99&sort=-payout`);
  render(<SettlementScreen view={{ role: 'owner', dealerId: '', month: MONTH }} />);
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: '다시 시도' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '초기화' }));
  await count(3);
  // 정렬은 조건이 아니라 그대로 둔다
  expect(window.location.search).toBe('?sort=-payout');
});

test('조건 없이 난 오류에는 「초기화」가 없다', async () => {
  broken = true;
  render(<SettlementScreen view={{ role: 'owner', dealerId: '', month: MONTH }} />);
  await screen.findByRole('button', { name: '다시 시도' });
  expect(screen.queryByRole('button', { name: '초기화' })).toBeNull();
});

test('검색칸: 치는 동안 목록을 다시 만들지 않는다', async () => {
  const user = await open(3);
  vi.mocked(sortRows).mockClear();
  await user.type(box(), '홍길');
  await screen.findByRole('option', { name: /홍길동/ });
  expect(box().value).toBe('홍길');
  expect(sortRows).not.toHaveBeenCalled();
});

test('검색칸: 고르지 않은 글자는 다른 곳을 누르거나 뒤로 가면 버린다', async () => {
  const user = await open(3);
  await go('?dealer=d-x2');
  await count(1);
  await user.type(box(), '알파');
  await back();
  await count(3);
  expect(box().value).toBe('');
  await user.type(box(), '알파');
  await user.click(document.body);
  expect(box().value).toBe('');
  expect(window.location.search).toBe('');
});

test('검색칸: 고른 이름은 남고, 초기화하거나 뒤로 가면 비워진다', async () => {
  const user = await open(3);
  await user.type(box(), '임꺽');
  await user.click(await screen.findByRole('option', { name: /임꺽정/ }));
  await count(1);
  expect(box().value).toBe('임꺽정');
  await user.click(screen.getByRole('button', { name: '초기화' }));
  await count(3);
  expect(box().value).toBe('');
  await back();
  await count(1);
  expect(box().value).toBe('임꺽정');
  await back();
  await count(3);
  expect(box().value).toBe('');
});

test('검색칸: 필터만 건 채 고르지 않은 글자도 초기화하면 비워진다', async () => {
  const user = await open(1, '?dealer=d-x2');
  await user.type(box(), '알파');
  await user.click(screen.getByRole('button', { name: '초기화', hidden: true }));
  await count(3);
  expect(box().value).toBe('');
});

const numbers = (page: number, total: number) => {
  cleanup();
  render(<Pager page={page} size={10} total={total} onPage={() => {}} />);
  return within(screen.getByRole('navigation')).getAllByText(/^(\d+|…)$/).map((el) => el.textContent).join(' ');
};

test('세로 번호: 일곱 개까지는 모두, 더 많으면 처음·끝과 지금 둘레만 보인다', () => {
  expect(numbers(3, 70)).toBe('1 2 3 4 5 6 7');
  expect(numbers(0, 1000)).toBe('1 2 3 4 5 … 100');
  expect(numbers(3, 1000)).toBe('1 2 3 4 5 … 100');
  expect(numbers(4, 1000)).toBe('1 … 4 5 6 … 100');
  expect(numbers(95, 1000)).toBe('1 … 95 96 97 … 100');
  expect(numbers(96, 1000)).toBe('1 … 96 97 98 99 100');
  expect(numbers(99, 1000)).toBe('1 … 96 97 98 99 100');
  expect(screen.getByRole('button', { name: '100페이지, 991–1000번째' }).getAttribute('aria-current')).toBe('true');
});

test('표: 딜러의 이름은 그 딜러의 줄 수만큼 이어진다', async () => {
  const many = (): Dataset => {
    const pharmas = ['가', '나', '다'].map((name, i) => ({ id: `p-${i}`, name: `${name}제약`, receivedRateBp: 4500, monthlyThreshold: 0 }));
    const dealers = ['김하나', '이두리'].map((name, i) => ({ id: `d-x${i + 1}`, name, kind: 'employee' as const, rates: { 'p-0': 3000, 'p-1': 3000, 'p-2': 3000 } }));
    const pairs = [[1, 0], [1, 1], [1, 2], [2, 0], [2, 1]] as const;
    return { pharmas, dealers, prescriptions: pairs.map(([d, p], i) => rx(`r${i}`, `d-x${d}`, `p-${p}`, '하늘의원', 1000)), confirmed: {} };
  };
  const data = JSON.parse((await getSettlement({ month: MONTH, headers: as('owner') }, many)).body) as Settlement;
  render(<SettlementTable widthKey="columns" columns={data.columns} rows={data.rows} totals={data.totals} focus={data.focus} showDealer found={false} sort={[]} onSort={() => {}} onDetail={() => {}} onTotal={() => {}} />);
  expect(screen.getAllByRole<HTMLTableCellElement>('rowheader').map((th) => [th.textContent, th.rowSpan])).toEqual([['김하나', 3], ['이두리', 2]]);
});
