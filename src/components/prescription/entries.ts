import dayjs from 'dayjs';
import { readList } from '@/lib/list-query';
import type { Prescription, PrescriptionInput, Prescriptions } from '@/lib/prescription-api';
import { suggest } from '@/lib/suggest';

// 처방 목록과 입력 창이 쓰는 순수 함수

/** 딜러와 제약사의 이름을 붙인 처방 */
export type Entry = Prescription & { dealer: string; pharma: string };
/** 주소의 ? 뒤에 두는 조건: ?q=한빛&verified=no */
export type Conditions = { q: string; unverified: boolean };

export const readConditions = (search: string): Conditions => ({ q: readList(search).q, unverified: new URLSearchParams(search).get('verified') === 'no' });
export const writeConditions = ({ q, unverified }: Conditions) => new URLSearchParams({ ...(q && { q }), ...(unverified && { verified: 'no' }) }).toString();

/** 이름을 붙이고 딜러, 제약사, 거래처 차례로 늘어놓는다. API 의 차례(ID)는 사람이 읽을 수 있는 차례가 아니다 */
export function entriesOf({ prescriptions, dealers, pharmas }: Prescriptions): Entry[] {
  const names = new Map([...dealers, ...pharmas].map(({ id, name }) => [id, name]));
  const place = new Map([...dealers, ...pharmas].map(({ id }, i) => [id, i]));
  const at = (id: string) => place.get(id) ?? 0;
  return prescriptions
    .map((p) => ({ ...p, dealer: names.get(p.dealerId) ?? p.dealerId, pharma: names.get(p.pharmaId) ?? p.pharmaId }))
    .sort((a, b) => at(a.dealerId) - at(b.dealerId) || at(a.pharmaId) - at(b.pharmaId) || a.hospital.localeCompare(b.hospital, 'ko'));
}

const plain = (text: string) => text.normalize('NFC').toLowerCase();

/** 정산 내역의 검색과 같다: 빈칸으로 나눈 낱말이 이름들에 모두 들어 있는 줄만 남는다 */
export function narrow(entries: Entry[], { q, unverified }: Conditions): Entry[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    const text = plain([e.dealer, e.pharma, e.hospital].join('\n'));
    return (!unverified || !e.verified) && words.every((word) => text.includes(word));
  });
}

const solid = (text: string) => text.replace(/\s+/g, '');
/** 이름을 찾는다. 첫소리와 덜 친 글자도 되고 띄어쓰기는 따지지 않는다. 하늘 의원과 하늘의원이 따로 등록되는 것을 막는다 */
export const matches = (typed: string, names: readonly string[]) => suggest(solid(typed), names.map((name) => ({ label: solid(name), kind: name }))).map((s) => s.kind);

/** 치는 중인 금액에 천 단위 쉼표를 넣는다. 숫자가 아닌 글자는 지우지 않고 그대로 보인다. 12.5 에서 점만 지우면 125 가 된다 */
export function amountText(typed: string): string {
  const digits = typed.replace(/[,\s원]/g, '');
  if (!/^\d+$/.test(digits)) return digits && typed;
  return digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+$)/g, ',');
}
/** 보낼 금액. 비었거나 숫자가 아니면 NaN 이고 JSON 에서 null 이 되어 서버가 금액 칸의 오류로 답한다. 0원으로 저장되지 않는다 */
export const amountOf = (text: string) => (/^[\d,]+$/.test(text) ? Number(text.replaceAll(',', '')) : NaN);

export const monthBefore = (month: string) => dayjs(month).subtract(1, 'month').format('YYYY-MM');

/** 저장된 것과 보낸 것이 같은지. 서버는 이름의 앞뒤 빈칸을 떼고 저장한다 */
export const sameInput = (a: PrescriptionInput, b: PrescriptionInput) =>
  a.dealerId === b.dealerId && a.pharmaId === b.pharmaId && a.amount === b.amount && a.verified === b.verified && a.hospital.normalize('NFC').trim() === b.hospital.normalize('NFC').trim();

type Pasted = { row: number; cells: string[] };
/** 붙여 넣은 줄이 앞서 거절된 줄과 같은 내용인지 견주는 글자 */
export const keyOf = ({ cells }: Pasted) => cells.join('\t');
/** 붙여 넣은 글에서 그 줄들만 남긴다. 엑셀이 따옴표로 감싼 칸에는 줄바꿈이 있을 수 있어, 그때는 읽은 칸으로 다시 짓는다 */
export function textOf(text: string, rows: Pasted[]): string {
  const lines = text.includes('"') ? [] : text.split(/\r\n|\r|\n/);
  return rows.map(({ row, cells }) => lines[row - 1] ?? cells.map((cell) => cell.replace(/\s+/g, ' ')).join('\t')).join('\n');
}
