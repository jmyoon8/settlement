// 목록의 줄 차례. 받은 줄을 다시 늘어놓기만 하고 값은 만들지 않는다.

export type Sort = { key: string; desc: boolean };

const TEXT = new Set(['dealerName', 'pharmaName', 'hospitals']);

/**
 * 칸을 누를 때마다: 첫 방향 → 반대 방향 → 빠짐. 여러 칸을 누르면 먼저 누른 칸이 1순위다.
 * 금액은 높은 것부터, 이름은 가나다부터 보는 일이 많아 첫 방향이 다르다.
 */
export function nextSort(list: Sort[], key: string): Sort[] {
  const first = !TEXT.has(key);
  const now = list.find((s) => s.key === key);
  if (!now) return [...list, { key, desc: first }];
  return now.desc === first ? list.map((s) => (s === now ? { key, desc: !first } : s)) : list.filter((s) => s !== now);
}

const isText = (v: unknown) => typeof v === 'string' || Array.isArray(v);
const compare = (a: unknown, b: unknown) => (isText(a) || isText(b) ? String(a ?? '').localeCompare(String(b ?? ''), 'ko') : Number(a ?? 0) - Number(b ?? 0));

/** 앞 칸이 같으면 다음 칸으로 견주고, 모두 같으면 원래 차례를 지킨다 */
export function sortRows<T extends Record<string, unknown>>(rows: T[], list: Sort[]): T[] {
  if (!list.length) return rows;
  return rows.toSorted((a, b) => {
    for (const { key, desc } of list) {
      const diff = compare(a[key], b[key]);
      if (diff) return desc ? -diff : diff;
    }
    return 0;
  });
}
