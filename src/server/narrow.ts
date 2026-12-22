import { visibleFields } from '../domain/policy.ts';
import type { Role, Settlement } from '../domain/types.ts';

/** 목록을 줄이는 조건 */
export interface Conditions {
  /** 볼 제약사 이름들. 확정 사본에는 제약사 ID 가 없어 이름으로 고른다 */
  pharma?: readonly string[] | undefined;
  /** 지급 기준: yes 충족, no 미충족 */
  met?: string | null | undefined;
  /** 찾을 글자. 빈칸으로 나누면 모두 들어 있는 줄만 남는다 */
  q?: string | null | undefined;
}

export const listOf = (value: string | readonly string[] | null | undefined): string[] => [...new Set([value ?? []].flat().filter(Boolean))];
const plain = (text: string) => text.normalize('NFC').toLowerCase();
const wordsOf = (q: string | null | undefined) => plain(q ?? '').split(/\s+/).filter(Boolean);

/** 딜러 말고 다른 조건으로 줄였는지. 그 역할에게 쓰지 않는 조건은 세지 않는다 */
export const isFiltered = ({ pharma, met, q }: Conditions, role: Role) => !!(listOf(pharma).length || wordsOf(q).length || (met && visibleFields(role).includes('thresholdMet')));

/**
 * 조건에 맞는 줄만 남긴다. 같은 칸에 여럿이면 「또는」, 다른 칸끼리는 「그리고」다. 가리기 전에 줄여야 합계도 남은 줄의 합이 된다.
 * 그 역할이 볼 수 있는 칸으로만 거른다. 못 보는 칸으로도 거르면, 줄이 나오는지만 보고 숨긴 값을 알아낼 수 있다.
 */
export function narrow(settlement: Settlement, role: Role, dealers: string[], { pharma, met, q }: Conditions): Settlement {
  const seen = visibleFields(role);
  const pharmas = listOf(pharma);
  const words = wordsOf(q);
  const texts = (['dealerName', 'pharmaName', 'hospitals'] as const).filter((f) => seen.includes(f));
  const rows = settlement.rows.filter((row) => {
    if (dealers.length && !dealers.includes(row.dealerId)) return false;
    if (pharmas.length && !pharmas.includes(row.pharmaName)) return false;
    if (met && seen.includes('thresholdMet') && met !== (row.thresholdMet ? 'yes' : 'no')) return false;
    const text = plain(texts.flatMap((f) => row[f]).join('\n'));
    return words.every((word) => text.includes(word));
  });
  return { ...settlement, rows };
}
