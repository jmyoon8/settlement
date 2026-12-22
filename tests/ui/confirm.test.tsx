import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SettlementScreen } from '@/components/settlement/settlement-screen';
import { api } from '@/lib/api';
import type { Role, View } from '@/lib/routes';
import { AppError, errorBody, ERRORS } from '../../src/domain/errors.ts';
import { confirmMonth } from '../../src/domain/settle.ts';
import type { Dataset } from '../../src/domain/types.ts';
import { getSettlement } from '../../src/server/api.ts';
import { monthVersion } from '../../src/server/store.ts';
import { as, MONTH, rx, smallData } from '../fixtures.ts';

// 한 달 확정의 확인 창. 정산은 실제 API 함수가 답하고, 확정은 서버와 같은 차례로 판을 견준 뒤 메모리의 자료만 바꾼다(DB 를 쓰지 않는다)

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
Element.prototype.scrollIntoView ??= () => {};
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search), usePathname: () => window.location.pathname }));
vi.mock('next/link', () => ({ default: (props: ComponentProps<'a'>) => <a {...props} />, useLinkStatus: () => ({ pending: false }) }));

let data: Dataset;
let role: Role;
/** 받은 확정 요청의 판 */
let posts: string[];
/** 확정한 뒤 답이 끊긴다 / 확정하기 전에 끊긴다 */
let cut: 'after' | 'before' | null;
/** 정산을 받지 못한다 */
let down: boolean;
/** 있으면 확정의 답을 이 약속까지 미룬다 */
let gate: Promise<void> | null;

const change = (over: Partial<Dataset>) => (data = { ...data, ...over });
const verified = () => change({ prescriptions: data.prescriptions.filter((p) => p.verified) });

beforeEach(() => {
  data = smallData();
  role = 'owner';
  posts = [];
  cut = null;
  down = false;
  gate = null;
  window.sessionStorage.clear();
  window.history.replaceState(null, '', `/owner/${MONTH}`);
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const url = new URL(config.url ?? '', 'http://localhost');
    const reply = (status: number, body: unknown) => ({ config, status, statusText: '', headers: { 'x-viewer': role === 'dealer' ? 'dealer/d-x1' : role }, data: body });
    if (config.method === 'post' && url.pathname === `/api/settlements/${MONTH}/confirm`) {
      const { version } = JSON.parse(config.data as string) as { version: string };
      posts.push(version);
      if (gate) await gate;
      if (cut === 'before') throw new AxiosError('끊김');
      try {
        const next = confirmMonth(data, MONTH, new Date('2026-12-22T00:00:00Z'));
        if (version !== monthVersion(data)) throw new AppError('settlement_changed');
        data = next;
      } catch (error) {
        const { code, status } = error as AppError;
        return reply(status, errorBody(code));
      }
      if (cut === 'after') throw new AxiosError('끊김');
      return reply(200, { month: MONTH, status: 'confirmed', confirmedAt: data.confirmed[MONTH]!.confirmedAt });
    }
    if (down) throw new AxiosError('끊김');
    if (url.pathname === '/api/months') return reply(200, { months: [{ month: MONTH, status: 'draft' }] });
    const p = url.searchParams;
    const { status, body } = await getSettlement({ month: MONTH, dealer: p.getAll('dealer'), pharma: p.getAll('pharma'), met: p.get('met'), q: p.get('q'), headers: as(role, role === 'dealer' ? 'd-x1' : undefined) }, () => data);
    return reply(status, JSON.parse(body));
  };
});
afterEach(cleanup);

const list = async (n: number, search = '') => {
  window.history.replaceState(null, '', `/${role}/${MONTH}${search}`);
  const view: View = { role, dealerId: role === 'dealer' ? 'd-x1' : '', month: MONTH };
  render(<SettlementScreen view={view} />);
  await waitFor(() => expect(heading().textContent).toContain(`${n}건`));
  return userEvent.setup();
};
const heading = () => within(screen.getByRole('region', { name: '정산 줄', hidden: true })).getByRole('heading', { level: 2, hidden: true });
const opener = () => screen.queryByRole('button', { name: '정산 확정', hidden: true });
const dialog = () => screen.getByRole('alertdialog');
const button = (name: string) => within(dialog()).getByRole<HTMLButtonElement>('button', { name });
const box = () => within(dialog()).getByRole<HTMLInputElement>('checkbox');
/** 창을 열고 그 달 전체를 받을 때까지 기다린다 */
const show = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(opener()!);
  await waitFor(() => expect(dialog().textContent).toContain('정산 건수'));
};
const says = (text: string) => waitFor(() => expect(within(dialog()).getByRole('alert').textContent).toContain(text));
const closed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

test.each<[Role, number]>([['accountant', 3], ['viewer', 3], ['dealer', 2]])('%s 에게는 확정 단추가 없다', async (who, n) => {
  role = who;
  await list(n);
  expect(opener()).toBeNull();
});

test('확정한 달에는 대표에게도 단추가 없다', async () => {
  data = confirmMonth(data, MONTH, new Date());
  await list(3);
  expect(opener()).toBeNull();
});

test('조건이 걸려 있어도 그 달 전체의 금액을 보이고 그 판으로 확정한다', async () => {
  verified();
  const user = await list(1, '?dealer=d-x2');
  await show(user);
  const text = dialog().textContent!;
  expect(text).toContain('2026년 11월 정산 확정');
  expect(text).toContain('검색이나 필터와 상관없이');
  expect(text).toContain('되돌릴 수 없습니다');
  // 손계산: 270,000 + 180,001 / 180,000 + 133,320 / 90,000 + 46,681 (fixtures.ts)
  for (const value of ['3건', '450,001', '313,320', '136,681']) expect(text).toContain(value);
  expect(within(dialog()).queryByRole('checkbox')).toBeNull();
  const version = monthVersion(data);
  await user.click(button('정산 확정'));
  await says('2026년 11월 정산을 확정했습니다');
  expect(posts).toEqual([version]);
});

test('확정하면 목록을 새로 받아 상태가 바뀌고 단추가 없어지며, 닫으면 초점이 상태로 간다', async () => {
  verified();
  const user = await list(3);
  expect(heading().textContent).toContain('정산 확정 전');
  await show(user);
  await user.click(button('정산 확정'));
  await says('2026년 11월 정산을 확정했습니다');
  await waitFor(() => expect(heading().textContent).toContain('확정된 달입니다'));
  expect(opener()).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(button('닫기')));
  await user.click(button('닫기'));
  await closed();
  await waitFor(() => expect(heading().contains(document.activeElement)).toBe(true));
  expect(document.activeElement!.textContent).toContain('확정된 달입니다');
});

test('미확인 처방이 있으면 건수를 알리고, 체크해야 확정할 수 있다', async () => {
  const user = await list(3);
  await show(user);
  expect(dialog().textContent).toContain('미확인 처방 1건이 있습니다');
  expect(button('정산 확정').disabled).toBe(true);
  await user.click(button('정산 확정'));
  expect(posts).toEqual([]);
  await user.click(box());
  expect(button('정산 확정').disabled).toBe(false);
  await user.click(button('정산 확정'));
  await says('2026년 11월 정산을 확정했습니다');
  expect(posts.length).toBe(1);
});

test('확정하는 동안에는 두 번 보내지 않고, 취소와 Esc 로 닫히지 않는다', async () => {
  verified();
  let done = () => {};
  gate = new Promise((r) => (done = r));
  const user = await list(3);
  await show(user);
  await user.dblClick(button('정산 확정'));
  const busy = button('확정하는 중');
  expect(document.activeElement).toBe(busy);
  // 화면 낭독기나 키보드로도 다시 눌리지 않는다
  busy.click();
  await user.keyboard('{Enter}{Escape}');
  expect(button('취소').disabled).toBe(true);
  expect(dialog()).toBeTruthy();
  done();
  await says('2026년 11월 정산을 확정했습니다');
  expect(posts.length).toBe(1);
});

test('자료가 바뀌었으면 새 금액을 보이고 체크를 풀어 다시 확인하게 한다', async () => {
  const user = await list(3);
  await show(user);
  await user.click(box());
  const old = monthVersion(data);
  // 임꺽정의 알파제약에 100,000 을 더한다: 500,003 × 45% = 225,001 → 받은 수수료 495,001
  change({ prescriptions: [...data.prescriptions, rx('r5', 'd-x2', 'p-a', '바다약국', 100_000)] });
  await user.click(button('정산 확정'));
  await says('변경되었습니다');
  expect(dialog().textContent).toContain('495,001');
  expect(box().checked).toBe(false);
  expect(button('정산 확정').disabled).toBe(true);
  expect(document.activeElement).toBe(button('취소'));
  expect(data.confirmed[MONTH]).toBeUndefined();
  // 뒤의 목록도 새 금액이다
  await waitFor(() => expect(screen.getByRole('region', { name: '정산 줄', hidden: true }).textContent).toContain('495,001'));
  await user.click(box());
  await user.click(button('정산 확정'));
  await says('2026년 11월 정산을 확정했습니다');
  expect(posts).toEqual([old, monthVersion({ ...data, confirmed: {} })]);
});

test('다른 사람이 먼저 확정했으면 알리고 목록의 상태를 맞춘다', async () => {
  verified();
  const user = await list(3);
  await show(user);
  data = confirmMonth(data, MONTH, new Date());
  await user.click(button('정산 확정'));
  await says('이미 확정되어 있습니다');
  await waitFor(() => expect(opener()).toBeNull());
  expect(heading().textContent).toContain('확정된 달입니다');
});

test('여는 사이에 이미 확정됐으면 금액 없이 알리고, 확정을 보내지 않는다', async () => {
  const user = await list(3);
  data = confirmMonth(data, MONTH, new Date());
  await user.click(opener()!);
  await says('이미 확정되어 있습니다');
  expect(within(dialog()).getAllByRole('button').map((b) => b.textContent)).toEqual(['닫기']);
});

test('정산할 처방이 없어졌으면 확정할 수 없다고 알린다', async () => {
  verified();
  const user = await list(3);
  await show(user);
  change({ prescriptions: [] });
  await user.click(button('정산 확정'));
  await says('확정할 수 없습니다');
  expect(within(dialog()).queryByRole('button', { name: '정산 확정' })).toBeNull();
});

test('확정한 뒤 답이 끊기면 다시 받아 확정된 것을 알린다', async () => {
  verified();
  cut = 'after';
  const user = await list(3);
  await show(user);
  await user.click(button('정산 확정'));
  await says('확정되었습니다');
  await waitFor(() => expect(opener()).toBeNull());
  expect(posts.length).toBe(1);
});

test('확정되기 전에 끊기면 아직 확정되지 않았다고 알리고 다시 누르게 한다', async () => {
  verified();
  cut = 'before';
  const user = await list(3);
  await show(user);
  await user.click(button('정산 확정'));
  await says('아직 확정되지 않았습니다');
  cut = null;
  await user.click(button('정산 확정'));
  await says('2026년 11월 정산을 확정했습니다');
});

test('확정됐는지도 확인하지 못하면 모른다고 말하고, 「다시 확인」은 확정을 다시 보내지 않는다', async () => {
  verified();
  cut = 'after';
  const user = await list(3);
  await show(user);
  down = true;
  await user.click(button('정산 확정'));
  await says('확인하지 못했습니다');
  expect(button('닫기').disabled).toBe(false);
  down = false;
  await user.click(button('다시 확인'));
  await says('확정되었습니다');
  expect(posts.length).toBe(1);
});

test('확정한 뒤 목록을 받지 못해도 확정했다는 창은 남는다', async () => {
  verified();
  const user = await list(3);
  await show(user);
  down = true;
  await user.click(button('정산 확정'));
  await screen.findByRole('button', { name: '다시 시도', hidden: true });
  await says('2026년 11월 정산을 확정했습니다');
});

test('그 달을 받지 못하면 까닭과 「다시 시도」를 보인다', async () => {
  const user = await list(3);
  down = true;
  await user.click(opener()!);
  await says('불러오지 못했습니다');
  down = false;
  await user.click(button('다시 시도'));
  await waitFor(() => expect(dialog().textContent).toContain('정산 건수'));
});

test.each(['취소', 'Esc'])('처음 초점은 취소이고, %s 로 닫으면 연 단추로 돌아간다', async (how) => {
  const user = await list(3);
  await show(user);
  expect(document.activeElement).toBe(button('취소'));
  await (how === 'Esc' ? user.keyboard('{Escape}') : user.click(button('취소')));
  await closed();
  await waitFor(() => expect(document.activeElement).toBe(opener()));
  expect(posts).toEqual([]);
  // 다시 열면 체크는 풀려 있다
  await show(user);
  expect(box().checked).toBe(false);
});

test('오류의 상태 코드는 서버의 표와 같다', () => {
  // 위의 가짜 확정이 서버와 다른 코드로 답하면 이 시험들이 뜻을 잃는다
  for (const code of ['settlement_changed', 'month_confirmed', 'month_empty'] as const) expect(ERRORS[code].status).toBe(409);
});
