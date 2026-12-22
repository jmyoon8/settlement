import { readFileSync } from 'node:fs';
import type { InternalAxiosRequestConfig } from 'axios';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentProps } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Brand } from '@/components/common/brand';
import { MonthPicker } from '@/components/common/month-picker';
import { LinkPending } from '@/components/common/link-pending';
import { LoadError, LoadStatus } from '@/components/common/load-state';
import { Money } from '@/components/common/money';
import { ConfirmBadge } from '@/components/common/status-badge';
import { TopButton } from '@/components/common/top-button';
import { DashboardScreen } from '@/components/dashboard/dashboard-screen';
import { AppHeader } from '@/components/layout/app-header';
import { NoticeBox } from '@/components/layout/notice-box';
import { LoginScreen } from '@/components/login/login-screen';
import { FilterDialog } from '@/components/settlement/filter-dialog';
import { Clip, Hint } from '@/components/settlement/hint';
import { Pager } from '@/components/settlement/pager';
import { SearchBox } from '@/components/settlement/search-box';
import { SettlementCards } from '@/components/settlement/settlement-cards';
import { SettlementTable } from '@/components/settlement/settlement-table';
import { ACCOUNTS } from '@/lib/accounts';
import { api } from '@/lib/api';
import { NO_FILTER } from '@/lib/list-query';
import type { Role } from '@/lib/routes';
import type { Settlement } from '@/lib/settlement-api';
import type { Sort } from '@/lib/sort';
import { getDashboard, getSettlement } from '../../src/server/api.ts';
import { as, MONTH, smallData } from '../fixtures.ts';

// 부품을 하나씩 그려 본다. 자료는 손으로 적지 않고 실제 API 함수가 준 것을 쓴다

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
Element.prototype.scrollTo = () => {};
let path = `/owner/${MONTH}`;
let pending = false;
vi.mock('next/navigation', () => ({ usePathname: () => path }));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} />, useLinkStatus: () => ({ pending }) }));

const dealerOf = (role: Role) => (role === 'dealer' ? 'd-x1' : undefined);
const settlement = async (role: Role): Promise<Settlement> => JSON.parse((await getSettlement({ month: MONTH, headers: as(role, dealerOf(role)) }, smallData)).body);
const owner = { role: 'owner', dealerId: '', month: MONTH } as const;

let calls: string[] = [];
let sent: unknown;
/** 이 역할로 로그인한 것처럼 대시보드와 내 이름에 답한다 */
function serve(role: Role, fail = false) {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = config.url ?? '';
    calls.push(`${config.method} ${url}`);
    sent = config.data;
    const viewer = { 'x-viewer': role === 'dealer' ? 'dealer/d-x1' : role };
    if (fail) return { config, status: 500, statusText: '', headers: viewer, data: {} };
    if (url.includes('/api/session')) return { config, status: 200, statusText: '', headers: viewer, data: { name: '홍길동', home: '/' } };
    if (url.includes('/api/months')) return { config, status: 200, statusText: '', headers: viewer, data: { months: [{ month: MONTH, status: 'draft' }, { month: '2026-10', status: 'confirmed' }] } };
    const res = await getDashboard({ month: /\d{4}-\d{2}/.exec(url)?.[0] ?? '', headers: as(role, dealerOf(role)) }, smallData);
    return { config, status: res.status, statusText: '', headers: viewer, data: JSON.parse(res.body) };
  };
}
beforeEach(() => {
  calls = [];
  path = `/owner/${MONTH}`;
  pending = false;
  serve('owner');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const text = () => document.body.textContent ?? '';

test('머리줄: 지금 탭을 알리고, 탭은 역할과 달을 지킨 주소로 간다', () => {
  render(<AppHeader />);
  const menu = within(screen.getByRole('navigation', { name: '메뉴' }));
  expect(menu.getByRole('link', { name: '정산 내역' }).getAttribute('aria-current')).toBe('page');
  expect(menu.getByRole('link', { name: '대시보드' }).getAttribute('href')).toBe(`/owner/dashboard/${MONTH}`);
  expect(screen.getByText('대표')).toBeTruthy();
});

test('머리줄: 딜러에게는 서버가 준 본인 이름이 보이고, 로그인 화면에는 머리줄이 없다', async () => {
  serve('dealer');
  path = `/dealer/d-01/${MONTH}`;
  const { unmount } = render(<AppHeader />);
  // 응답의 주인(d-x1)과 주소의 딜러(d-01)가 다르면 남의 이름을 쓰지 않는다
  expect(await screen.findByText('딜러 1')).toBeTruthy();
  expect(text()).not.toContain('홍길동');
  unmount();
  path = '/login';
  expect(render(<AppHeader />).container.innerHTML).toBe('');
});

test('머리줄: 글자 크기를 바꾸면 화면에 표시하고 기억한다', async () => {
  document.documentElement.dataset.textKey = 'settlement-text:owner';
  render(<AppHeader />);
  const button = screen.getByRole('button', { name: /글자 크게/ });
  await userEvent.click(button);
  expect(document.documentElement.dataset.text).toBe('large');
  expect(localStorage.getItem('settlement-text:owner')).toBe('large');
  await userEvent.click(button);
  expect(document.documentElement.dataset.text).toBeUndefined();
});

test('머리줄: 로그아웃을 누르면 서버에 로그아웃을 알린다', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<AppHeader />);
  await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));
  expect(calls).toContain('delete /api/session');
});

test('이름표: 좁은 화면에서도 읽히는 이름이 있다', () => {
  render(<Brand compact />);
  expect(screen.getByText('역할별 정산')).toBeTruthy();
});

test('이름표: 파비콘과 같은 그림이다', () => {
  const { container } = render(<Brand />);
  const icon = readFileSync('src/app/icon.svg', 'utf8');
  const shape = container.querySelector('path')?.getAttribute('d');
  expect(shape).toBeTruthy();
  expect(icon).toContain(`d="${shape}"`);
});

test('로그인 화면: 계정 14개가 모두 있고, 누르면 그 계정으로 로그인한다', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<LoginScreen />);
  const buttons = screen.getAllByRole('listitem');
  expect(buttons.length).toBe(ACCOUNTS.length);
  expect(ACCOUNTS.length).toBe(14);
  // 첫 계정이 아닌 것을 눌러, 늘 같은 계정을 보내는 잘못도 잡는다
  await userEvent.click(within(buttons[4]!).getByRole('button'));
  expect(calls).toEqual(['post /api/session']);
  const { id, password } = ACCOUNTS[4]!;
  expect(JSON.parse(String(sent))).toEqual({ id, password });
});

test('달 고르기: 조건을 들고 옮기고, 자료가 없는 달과 끝 달은 갈 수 없다', async () => {
  render(<MonthPicker view={owner} search="q=abc" />);
  expect((await screen.findByRole('link', { name: '이전 달' })).getAttribute('href')).toBe('/owner/2026-10?q=abc');
  expect(calls).toEqual(['get /api/months']);
  expect(screen.getByRole('link', { name: '다음 달 없음' }).getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(screen.getByRole('button', { name: /달 고르기/ }));
  expect((await screen.findByRole('link', { name: '10월' })).getAttribute('href')).toBe('/owner/2026-10?q=abc');
  expect(screen.getByRole('link', { name: '11월' }).getAttribute('aria-current')).toBe('page');
  expect(screen.queryByRole('link', { name: /^9월/ })).toBeNull();
  expect(text()).toContain('9월 자료 없음');
});

const dialog = async (role: Role, onApply = vi.fn()) => {
  const data = await settlement(role);
  render(<FilterDialog view={{ role, dealerId: dealerOf(role) ?? '', month: MONTH }} filter={NO_FILTER} sort={[]} onApply={onApply} options={data.options} columns={data.columns} cols="many" />);
  return onApply;
};

test('필터 창: 여러 개를 고르고 「적용」을 눌러야 바뀐다', async () => {
  const onApply = await dialog('owner');
  await userEvent.click(screen.getByRole('button', { name: '필터' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: '홍길동' }));
  await userEvent.click(screen.getByRole('checkbox', { name: '알파제약' }));
  await userEvent.click(screen.getByRole('checkbox', { name: '미충족' }));
  await userEvent.click(screen.getByRole('button', { name: /딜러 지급액/ }));
  expect(onApply).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '적용' }));
  expect(onApply).toHaveBeenCalledWith({ filter: { dealers: ['d-x1'], pharmas: ['알파제약'], met: 'no' }, sort: [{ key: 'payout', desc: true }] });
});

test('필터 창: 닫으면 고르던 것을 버리고, 초기화는 고른 것을 모두 푼다', async () => {
  const onApply = await dialog('owner');
  await userEvent.click(screen.getByRole('button', { name: '필터' }));
  await userEvent.click(await screen.findByRole('checkbox', { name: '홍길동' }));
  await userEvent.click(screen.getByRole('button', { name: '초기화' }));
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '홍길동' }).checked).toBe(false);
  await userEvent.click(screen.getByRole('checkbox', { name: '임꺽정' }));
  await userEvent.click(screen.getByRole('button', { name: '닫기' }));
  await userEvent.click(await screen.findByRole('button', { name: '필터' }));
  expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: '임꺽정' })).checked).toBe(false);
  expect(onApply).not.toHaveBeenCalled();
});

test('필터 창: 못 보는 칸의 조건은 없다(보기 전용은 지급 기준, 딜러는 딜러)', async () => {
  await dialog('viewer');
  await userEvent.click(screen.getByRole('button', { name: '필터' }));
  await screen.findByRole('checkbox', { name: '홍길동' });
  expect(screen.queryByRole('checkbox', { name: '충족' })).toBeNull();
  cleanup();
  await dialog('dealer');
  await userEvent.click(screen.getByRole('button', { name: '필터' }));
  await screen.findByRole('checkbox', { name: '알파제약' });
  expect(screen.queryByRole('checkbox', { name: '홍길동' })).toBeNull();
});

test('검색칸: 첫소리로 이름을 보이고, 고르거나 다 지웠을 때만 찾는다', async () => {
  const onSearch = vi.fn();
  function Box() {
    const [typed, setTyped] = useState('');
    return <SearchBox role="owner" cols="many" label="딜러, 제약사" value={typed} names={[{ label: '홍길동', kind: '딜러' }, { label: '알파제약', kind: '제약사' }]} onType={(t) => setTyped(t ?? '')} onSearch={(q) => { setTyped(q); onSearch(q); }} />;
  }
  render(<Box />);
  const input = screen.getByRole('combobox', { name: /딜러, 제약사 검색/ });
  await userEvent.type(input, 'ㅎㄱ');
  expect((await screen.findByRole('option')).textContent).toBe('홍길동딜러');
  expect(onSearch).not.toHaveBeenCalled();
  await userEvent.keyboard('{Enter}');
  expect(onSearch).toHaveBeenLastCalledWith('홍길동');
  await userEvent.clear(input);
  expect(onSearch).toHaveBeenLastCalledWith('');
  expect(onSearch).toHaveBeenCalledTimes(2);
});

test('세로 번호: 줄 범위를 읽어 주고, 처음과 끝에서는 더 가지 않는다', async () => {
  const onPage = vi.fn();
  render(<Pager page={0} size={10} total={25} onPage={onPage} />);
  expect(screen.getByRole('button', { name: '3페이지, 21–25번째' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '이전 위치' }));
  expect(onPage).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '다음 위치' }));
  await userEvent.click(screen.getByRole('button', { name: /^3페이지/ }));
  expect(onPage.mock.calls).toEqual([[1], [2]]);
});

test('맨 위로: 한 화면 넘게 내려가야 보이고, 누르면 맨 위로 간다', async () => {
  const scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<TopButton />);
  const button = screen.getByRole('button', { name: '맨 위로' });
  expect(button.className).toContain('invisible');
  await act(async () => {
    Object.defineProperty(window, 'scrollY', { value: window.innerHeight + 1, configurable: true });
    fireEvent.scroll(window);
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(button.className).not.toContain('invisible');
  fireEvent.click(button);
  expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
});

test('알림함: 열어야 부르고, 역할이 보는 금액만 있다', async () => {
  serve('accountant');
  render(<NoticeBox role="accountant" dealerId="" />);
  expect(calls).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: '알림' }));
  expect(await screen.findByText('받은 수수료')).toBeTruthy();
  expect(text()).not.toContain('회사 수익');
  expect(text()).toContain('미충족으로 지급액이 없는 정산 1건');
});

test('알림함: 받지 못하면 그렇다고 알린다', async () => {
  serve('owner', true);
  render(<NoticeBox role="owner" dealerId="" />);
  await userEvent.click(screen.getByRole('button', { name: '알림' }));
  expect((await screen.findByRole('alert')).textContent).toContain('알림을 불러오지 못했습니다');
});

test('낱말 설명: 설명이 있으면 읽어 주고, 없으면 글자만 둔다', () => {
  render(<Hint text="뜻입니다">처방 금액</Hint>);
  expect(screen.getByRole('button').textContent).toBe('처방 금액. 뜻입니다');
  cleanup();
  render(<Hint text={undefined}>딜러</Hint>);
  expect(screen.queryByRole('button')).toBeNull();
  render(<Clip text="아주 긴 거래처 이름" />);
  expect(screen.getByText('아주 긴 거래처 이름')).toBeTruthy();
});

const table = async (role: Role, over: { sort?: Sort[]; found?: boolean } = {}) => {
  const data = await settlement(role);
  const on = { onSort: vi.fn(), onDetail: vi.fn(), onTotal: vi.fn() };
  render(<SettlementTable widthKey="columns" columns={data.columns} rows={data.rows} totals={data.totals} focus={data.focus} showDealer={role !== 'dealer'} found={over.found ?? false} sort={over.sort ?? []} {...on} />);
  return { data, ...on };
};

test.each(['owner', 'accountant', 'viewer', 'dealer'] as const)('표: %s 의 머리글은 API 가 준 칸 그대로다', async (role) => {
  const { data } = await table(role);
  const heads = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
  const want = data.columns.filter((c) => c.key !== 'dealerId' && (role !== 'dealer' || c.key !== 'dealerName')).map((c) => c.label);
  expect(heads.length).toBe(want.length + 1);
  want.forEach((label, i) => expect(heads[i]?.startsWith(label)).toBe(true));
});

test('표: 합계는 API 의 값이고, 눌러서 상세와 정렬을 부른다', async () => {
  const { onSort, onDetail, onTotal } = await table('owner');
  // 90,000 + 46,681 (손으로 계산한 회사 수익)
  expect(text()).toContain('136,681원');
  expect(text()).toContain('전체 3건 합계');
  await userEvent.click(screen.getByRole('button', { name: /^회사 수익/ }));
  expect(onSort).toHaveBeenCalledWith([{ key: 'companyMargin', desc: true }]);
  await userEvent.click(screen.getByRole('button', { name: /홍길동 알파제약 상세 보기/ }));
  expect(onDetail).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: /합계 상세 보기/ }));
  expect(onTotal).toHaveBeenCalledTimes(1);
});

test('표: 정렬하면 방향을 알리고 이름을 묶지 않으며, 거른 합계는 「검색 결과」라고 적는다', async () => {
  await table('owner');
  expect(screen.getAllByRole('rowheader').length).toBe(2);
  cleanup();
  await table('owner', { sort: [{ key: 'payout', desc: true }], found: true });
  expect(screen.getAllByRole('rowheader').length).toBe(3);
  expect(screen.getByRole('columnheader', { name: /^딜러 지급액/ }).getAttribute('aria-sort')).toBe('descending');
  expect(text()).toContain('검색 결과 3건 합계');
});

test.each(['owner', 'dealer'] as const)('휴대폰 카드: %s 의 줄마다 하나이고, 누르면 상세를 부른다', async (role) => {
  const data = await settlement(role);
  const onDetail = vi.fn();
  render(<SettlementCards columns={data.columns} rows={data.rows} focus={data.focus} showDealer={role !== 'dealer'} found={false} sort={[]} onDetail={onDetail} />);
  const cards = screen.getAllByRole('button');
  expect(cards.length).toBe(data.rows.length);
  if (role === 'dealer') expect(text()).not.toContain('임꺽정');
  await userEvent.click(cards[0]!);
  expect(onDetail).toHaveBeenCalledTimes(1);
});

test('금액과 배지: 읽히는 글자는 그대로이고, 상태를 글자로도 적는다', () => {
  render(<p><Money text="1,234원" /></p>);
  expect(text()).toBe('1,234원');
  render(<ConfirmBadge status="confirmed" />);
  expect(screen.getByText('정산 확정')).toBeTruthy();
});

test('대시보드: 가장 중요한 금액이 맨 앞이고, 보기 전용에게는 지급액만 있다', async () => {
  render(<DashboardScreen view={{ ...owner, tab: 'dashboard' }} />);
  await waitFor(() => expect(within(screen.getByRole('region', { name: '이 달 요약' })).getByText('회사 수익')).toBeTruthy());
  expect(screen.getByRole('region', { name: '이 달 요약' }).textContent?.startsWith('회사 수익136,681원')).toBe(true);
  cleanup();
  serve('viewer');
  render(<DashboardScreen view={{ role: 'viewer', dealerId: '', month: MONTH, tab: 'dashboard' }} />);
  await waitFor(() => expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('false'));
  expect(text()).not.toMatch(/회사 수익|받은 수수료|처방 금액/);
});

test('대시보드: 막대마다 가장 큰 것 하나만 강조색이다', async () => {
  render(<DashboardScreen view={{ ...owner, tab: 'dashboard' }} />);
  const panel = (await screen.findByRole('heading', { name: '딜러별 회사 수익' })).closest('section')!;
  const bars = within(panel).getAllByRole('listitem').map((li) => li.querySelector<HTMLElement>('[style]')!);
  expect(bars.map((b) => [b.style.width === '100%', b.classList.contains('bg-primary')])).toEqual([[true, true], [false, false]]);
});

test('불러오는 중과 오류: 글로 알리고, 다시 시도를 부른다', async () => {
  const { rerender } = render(<LoadStatus count={undefined} loading />);
  expect(screen.getByRole('status').textContent).toBe('정산을 불러오는 중입니다');
  rerender(<LoadStatus count={3} loading={false} />);
  expect(screen.getByRole('status').textContent).toBe('정산 3건을 불러왔습니다');
  const retry = vi.fn();
  render(<LoadError role="owner" message="오류 글" onRetry={retry} />);
  expect(text()).toContain('오류 글');
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('링크를 누르고 기다리는 동안에만 로딩바가 있다', () => {
  expect(render(<LinkPending />).container.innerHTML).toBe('');
  pending = true;
  expect(render(<LinkPending />).container.innerHTML).toContain('loading-bar');
});
