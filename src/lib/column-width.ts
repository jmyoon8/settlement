// 표의 칸 너비. 사람이 끌어서 바꾼 너비는 표와 계정마다 브라우저에 남긴다.
// px 가 아니라 표에서 차지하는 비율로 남겨 창 폭이 달라져도 맞는다. 화면에 놓을 때는 언제나 최소 폭이 비율보다 먼저다

/** width 와 min 은 여백을 뺀 내용의 폭이고, rem 이라 「글자 크게」에서 함께 커진다. 남는 폭은 grow 의 몫대로 나눠 가진다 */
export type Column = { key: string; width: number; min: number; grow: number };

/** 칸 이름 → 표 전체에서 차지하는 비율 */
type Shares = Record<string, number>;

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** 역할마다 칸이 다르고 딜러는 여럿이라 계정마다 나눈다. 글자 크기(text-size.ts)처럼 주소의 역할과 딜러가 곧 로그인한 계정이다 */
export const widthKey = (table: string, { role, dealerId }: { role: string; dealerId: string }) => ['settlement-columns', table, role, dealerId].filter(Boolean).join(':');

/** 첫 칸의 왼쪽과 마지막 칸의 오른쪽 여백(rem). 카드 안쪽 여백과 같다 */
const EDGE = 1.5;
/** 경계 양쪽의 여백은 모든 칸이 같다. 1rem 을 주되, 폭이 모자라면 모든 칸이 함께 0.5rem 까지 줄인다 */
export function cellPad(columns: Column[], total: number, rem: number): number {
  const content = sum(columns.map((c) => c.width * rem)) + 2 * EDGE * rem;
  return clamp((total - content) / (2 * (columns.length - 1)), rem / 2, rem);
}

/** 내용의 폭(px)에 여백을 더한 칸의 폭 */
export const withPad = (content: number[], pad: number, rem: number) => content.map((w, i) => w + 2 * pad + (i === 0 || i === content.length - 1 ? EDGE * rem - pad : 0));

/** 기본 너비(px): 내용과 여백만큼 주고, 남는 폭을 똑같이 나눠 칸 사이가 고르게 보인다 */
export function defaultWidths(columns: Column[], total: number, rem: number): number[] {
  const widths = withPad(columns.map((c) => c.width * rem), cellPad(columns, total, rem), rem);
  const extra = (total - sum(widths)) / sum(columns.map((c) => c.grow));
  return columns.map((c, i) => (widths[i] ?? 0) + extra * c.grow);
}

/** 합이 total 이면서 어느 칸도 mins 보다 좁지 않게 한다. 모자란 만큼은 여유가 있는 칸들이 여유에 비례해 내놓는다 */
export function fitWidths(widths: number[], mins: number[], total: number): number[] {
  const slack = widths.map((w, i) => Math.max(0, w - (mins[i] ?? 0)));
  const room = Math.max(0, total - sum(mins));
  const keep = sum(slack) ? room / sum(slack) : 0;
  return widths.map((_, i) => (mins[i] ?? 0) + (slack[i] ?? 0) * keep);
}

/** 깨졌거나 칸 구성이 다르면 없는 것으로 본다 */
export function readShares(key: string, columns: Column[]): number[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Shares | null;
    if (!saved || Object.keys(saved).length !== columns.length) return null;
    const shares = columns.map((c) => saved[c.key]);
    const whole = shares.every((n): n is number => typeof n === 'number' && n > 0) && Math.abs(sum(shares) - 1) < 0.01;
    return whole ? shares : null;
  } catch {
    return null;
  }
}

/** null 이면 지운다 */
export function saveShares(key: string, columns: Column[], widths: number[] | null) {
  // 저장을 막은 브라우저에서도 지금 화면은 바뀐다
  try {
    if (widths) localStorage.setItem(key, JSON.stringify(Object.fromEntries(columns.map((c, i) => [c.key, (widths[i] ?? 0) / sum(widths)]))));
    else localStorage.removeItem(key);
  } catch {}
}
