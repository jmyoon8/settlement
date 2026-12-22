import { filterQuery } from './settlement-api.ts';
import type { Sort } from './sort.ts';

// 정산 내역의 검색어·필터·정렬은 주소의 ? 뒤에 둔다. 새로 고치거나 주소를 건네도 같은 목록이 열리고, 뒤로 가기로 앞 조건에 돌아간다.
// 조건의 이름은 정산 API 와 같고, 정렬은 화면만 쓴다: ?dealer=d-02&met=no&q=한빛&sort=-payout (앞의 - 는 높은 순)

/** 빈 목록과 빈 글자는 「전체」다 */
export type Filter = { dealers: string[]; pharmas: string[]; met: '' | 'yes' | 'no' };
export const NO_FILTER: Filter = { dealers: [], pharmas: [], met: '' };
export type List = { q: string; sort: Sort[]; filter: Filter };

const all = (params: URLSearchParams, name: string) => [...new Set(params.getAll(name).filter(Boolean))];

/** 사람이 고쳐 적을 수 있는 글자다. 모르는 것은 버린다. 무엇을 볼 수 있는지는 API 가 정한다 */
export function readList(search: string): List {
  const params = new URLSearchParams(search);
  const met = params.get('met');
  const sort = new Map<string, Sort>();
  for (const text of params.getAll('sort')) {
    const key = /^-?([a-zA-Z]+)$/.exec(text)?.[1];
    if (key && !sort.has(key)) sort.set(key, { key, desc: text.startsWith('-') });
  }
  return {
    q: (params.get('q') ?? '').trim().slice(0, 50),
    sort: [...sort.values()],
    filter: { dealers: all(params, 'dealer'), pharmas: all(params, 'pharma'), met: met === 'yes' || met === 'no' ? met : '' },
  };
}

export const writeList = ({ q, sort, filter }: List) => [filterQuery({ ...filter, q }), ...sort.map(({ key, desc }) => `sort=${desc ? '-' : ''}${key}`)].filter(Boolean).join('&');
