// 검색의 자동완성. 후보 이름은 API 가 준 것(그 역할이 볼 수 있는 이름)만 받는다.

export type Name = { label: string; kind: string };
/** value 는 고르면 검색어가 될 글자다 */
export type Suggestion = Name & { value: string };

const FIRST = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const LIMIT = 6;

/** 글자마다 첫소리만: 김민수 → ㄱㅁㅅ */
const firsts = (text: string) => text.replace(/[가-힣]/g, (c) => FIRST[Math.floor((c.charCodeAt(0) - 0xac00) / 588)] ?? c);
/** 낱소리로 푼다. 「김」을 치는 중인 「기」와 「김ㅁ」도 「김민수」의 앞부분이 된다 */
const sounds = (text: string) => text.toLowerCase().replace(/[ㄱ-ㅎ]$/, (c) => (FIRST.includes(c) ? String.fromCharCode(0x1100 + FIRST.indexOf(c)) : c)).normalize('NFD');

/** 마지막 낱말에 맞는 이름. 앞에 친 낱말은 그대로 둔다(낱말을 나눠 치면 모두 들어 있는 줄을 찾는다). 첫소리만 친 낱말은 찾을 수 없어 뺀다 */
export function suggest(typed: string, names: readonly Name[]): Suggestion[] {
  const at = typed.search(/\S*$/);
  const word = typed.slice(at);
  const before = typed.slice(0, at).split(/\s+/).filter((w) => w && !/[ㄱ-ㅎㅏ-ㅣ]/.test(w));
  if (!word) return [];
  const turn = /^[ㄱ-ㅎ]+$/.test(word) ? firsts : sounds;
  const want = turn === firsts ? word : sounds(word);
  const found = names.map((name) => ({ name, where: turn(name.label).indexOf(want) })).filter(({ where }) => where >= 0);
  return found
    .toSorted((a, b) => Number(a.where > 0) - Number(b.where > 0))
    .slice(0, LIMIT)
    .map(({ name }) => ({ ...name, value: [...before, name.label].join(' ') }));
}
