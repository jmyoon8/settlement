import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SettlementTable } from '@/components/settlement/settlement-table';
import { widthKey } from '@/lib/column-width';
import type { Role } from '@/lib/routes';
import type { Settlement } from '@/lib/settlement-api';
import { getSettlement } from '../../src/server/api.ts';
import { as, MONTH, smallData } from '../fixtures.ts';

// 칸 너비를 끌어서 바꾸기. jsdom 은 크기를 재지 못해 표의 폭과 글자의 폭만 정해 준다

vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});
// jsdom 에는 PointerEvent 가 없어 좌표와 단추가 빠진다
vi.stubGlobal('PointerEvent', class extends MouseEvent {});
Element.prototype.setPointerCapture = () => {};
Element.prototype.scrollTo = () => {};

let total = 1600;
/** 가장 긴 금액의 폭 */
let money = 100;
beforeEach(() => {
  total = 1600;
  money = 100;
  localStorage.clear();
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => total);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { width: this.hasAttribute('data-fit') ? money : 0 } as DOMRect;
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const onSort = vi.fn();
const KEY = widthKey('settlement', { role: 'owner', dealerId: '' });
async function open(role: Role = 'owner', dealerId = '') {
  cleanup();
  const data = JSON.parse((await getSettlement({ month: MONTH, headers: as(role, dealerId || undefined) }, smallData)).body) as Settlement;
  render(<SettlementTable widthKey={widthKey('settlement', { role, dealerId })} columns={data.columns} rows={data.rows} totals={data.totals} focus={data.focus} showDealer={role !== 'dealer'} found={false} sort={[]} onSort={onSort} onDetail={() => {}} onTotal={() => {}} />);
}
const cols = () => [...document.querySelectorAll('col')].map((col) => (parseFloat(col.style.width) / 100) * total);
const handle = (name: string) => screen.getByRole('separator', { name: `${name} 칸 너비` });
const drag = (name: string, dx: number) => {
  fireEvent.pointerDown(handle(name), { clientX: 500, button: 0 });
  fireEvent.pointerMove(handle(name), { clientX: 500 + dx });
  fireEvent.pointerUp(handle(name), { clientX: 500 + dx });
};
const PHARMA = 1;
/** 글자의 폭에 양쪽 여백 16px 를 더한 최소 폭 */
const least = (text: number) => text + 32;
const same = (a: number[], b: number[]) => a.forEach((n, i) => expect(n).toBeCloseTo(b[i] ?? NaN, 1));

test('끌면 양옆 두 칸만 폭을 나눠 갖고 표 전체의 폭은 그대로다. 새로 열어도 남는다', async () => {
  await open();
  const before = cols();
  expect(before.reduce((a, b) => a + b)).toBeCloseTo(total, 1);
  drag('제약사', 30);
  const after = cols();
  same(after, before.map((w, i) => w + (i === PHARMA ? 30 : i === PHARMA + 1 ? -30 : 0)));
  await open();
  same(cols(), after);
});

test('끌기를 끝내도 정렬은 눌리지 않고, 누르기만 하면 아무것도 남기지 않는다', async () => {
  await open();
  drag('제약사', 30);
  fireEvent.click(handle('제약사'));
  expect(onSort).not.toHaveBeenCalled();
  localStorage.clear();
  await open();
  fireEvent.pointerDown(handle('제약사'), { clientX: 500, button: 0 });
  fireEvent.pointerUp(handle('제약사'), { clientX: 500 });
  // 끌었다가 제자리로 돌려놓은 것도 바꾼 것이 아니다
  fireEvent.pointerDown(handle('제약사'), { clientX: 500, button: 0 });
  fireEvent.pointerMove(handle('제약사'), { clientX: 530 });
  fireEvent.pointerMove(handle('제약사'), { clientX: 500 });
  fireEvent.pointerUp(handle('제약사'), { clientX: 500 });
  expect(localStorage.length).toBe(0);
  expect(document.querySelector<HTMLElement>('[data-reset]')?.hidden).toBe(true);
});

test('화살표로 바꾸고, Enter 와 두 번 누르기는 그 칸을, 단추는 모든 칸을 기본으로 되돌린다', async () => {
  const user = userEvent.setup();
  await open();
  const base = cols();
  const reset = () => document.querySelector<HTMLElement>('[data-reset]');
  expect(reset()?.hidden).toBe(true);
  handle('제약사').focus();
  await user.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}');
  expect(cols()[PHARMA]).toBeCloseTo((base[PHARMA] ?? 0) + 8, 1);
  expect(handle('제약사').getAttribute('aria-valuenow')).toBe(String(Math.round((base[PHARMA] ?? 0) + 8)));
  expect(reset()?.hidden).toBe(false);
  await user.keyboard('{Enter}');
  same(cols(), base);
  expect(localStorage.getItem(KEY)).toBeNull();
  drag('제약사', 30);
  fireEvent.doubleClick(handle('제약사'));
  same(cols(), base);
  drag('제약사', 30);
  drag('받은 수수료', 20);
  await user.click(screen.getByRole('button', { name: '기본 너비' }));
  same(cols(), base);
  expect(localStorage.length).toBe(0);
});

test('금액 칸은 금액이 다 들어가는 폭 아래로 줄지 않는다. 창이 좁아지거나 금액이 길어져도 저장한 비율보다 먼저다', async () => {
  await open();
  drag('받은 수수료', -900);
  const RECEIVED = 6;
  expect(cols()[RECEIVED]).toBeCloseTo(least(100), 1);
  expect(handle('받은 수수료').getAttribute('aria-valuemin')).toBe(String(least(100)));
  total = 1300;
  await open();
  expect(cols()[RECEIVED]).toBeCloseTo(least(100), 1);
  money = 110;
  await open();
  expect(cols()[RECEIVED]).toBeCloseTo(least(110), 1);
  expect(cols().reduce((a, b) => a + b)).toBeCloseTo(total, 1);
});

test('역할과 딜러마다 따로 남는다', async () => {
  await open('dealer', 'd-x1');
  const dealer = cols();
  await open();
  drag('제약사', 30);
  await open('dealer', 'd-x1');
  same(cols(), dealer);
  drag('제약사', 40);
  expect(Object.keys(localStorage).sort()).toEqual(['settlement-columns:settlement:dealer:d-x1', 'settlement-columns:settlement:owner']);
  await open('dealer', 'd-x2');
  same(cols(), dealer);
});

test('깨졌거나 칸 구성이 다른 값, 막힌 저장소는 기본 너비로 보인다', async () => {
  await open();
  const base = cols();
  drag('제약사', 30);
  const good = JSON.parse(localStorage.getItem(KEY) ?? '') as Record<string, number>;
  const { pharmaName, ...missing } = good;
  for (const bad of ['{', 'null', '[]', '"글자"', '7', JSON.stringify(missing), JSON.stringify({ ...missing, other: pharmaName }), JSON.stringify({ ...good, pharmaName: -1 }), JSON.stringify({ ...good, pharmaName: '0.1' }), JSON.stringify({ ...good, pharmaName: 5 })]) {
    localStorage.setItem(KEY, bad);
    await open();
    same(cols(), base);
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('막힘'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('막힘'); });
  await open();
  same(cols(), base);
  // 남기지 못해도 지금 화면은 바뀐다
  drag('제약사', 30);
  expect(cols()[PHARMA]).toBeCloseTo((base[PHARMA] ?? 0) + 30, 1);
});

test('끄는 동안 접은 줄은 놓으면 모두 돌아온다', async () => {
  // 줄마다 40px, 보이는 높이는 0 이라 첫 줄 아래는 모두 화면 밖이다
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLTableRowElement ? this.sectionRowIndex * 40 : 0;
  });
  await open();
  const hidden = () => [...document.querySelectorAll<HTMLElement>('tbody tr')].filter((row) => row.style.display === 'none').length;
  fireEvent.pointerDown(handle('제약사'), { clientX: 500, button: 0 });
  expect(hidden()).toBe(0);
  fireEvent.pointerMove(handle('제약사'), { clientX: 510 });
  expect(hidden()).toBeGreaterThan(0);
  fireEvent.pointerUp(handle('제약사'), { clientX: 510 });
  expect(hidden()).toBe(0);
  expect(document.querySelector('table')?.style.marginBlock).toBe('');
});

test('스크롤로 번호가 바뀌어도 표의 줄은 다시 그리지 않는다', async () => {
  const format = await import('@/views/format');
  const cellText = vi.spyOn(format, 'cellText');
  await open();
  const box = document.querySelector('table')?.parentElement;
  cellText.mockClear();
  if (box) fireEvent.scroll(box);
  await new Promise((r) => requestAnimationFrame(r));
  expect(cellText).not.toHaveBeenCalled();
});
