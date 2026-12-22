import { hospitalText } from '../views/format.ts';
import type { PrescriptionInput, Prescriptions } from './prescription-api.ts';

// 엑셀에서 복사해 붙여 넣은 글자를 처방으로 바꾼다. 칸 차례는 딜러, 제약사, 거래처, 처방 금액, 확인 여부다

export type PasteCode = 'columns_invalid' | 'dealer_unknown' | 'dealer_ambiguous' | 'pharma_unknown' | 'pharma_ambiguous' | 'hospital_invalid' | 'amount_invalid' | 'verified_invalid';
/** row 는 붙여 넣은 표의 몇째 줄인지(머리글과 빈 줄도 센다), cells 는 보여 줄 다섯 칸의 글자다. 틀린 줄에는 code 가, 맞는 줄에는 input 이 있다 */
export type PasteRow = { row: number; cells: string[] } & ({ input: PrescriptionInput } | { code: PasteCode });

/** 서버의 상한과 같다(tests/paste-rows.test.ts 가 견준다) */
const MAX_AMOUNT = 100_000_000_000;
const COLUMNS = 5;
const AMOUNT = /^(\d+|\d{1,3}(,\d{3})+)\s*원?$/;
const YES = new Set(['확인', '확인됨', '확인완료', 'o', 'y', 'yes', 'true', '1']);
const NO = new Set(['', '미확인', 'x', 'n', 'no', 'false', '0']);

export function pasteRows(text: string, { dealers, pharmas }: Pick<Prescriptions, 'dealers' | 'pharmas'>): PasteRow[] {
  const dealerIds = idsByName(dealers);
  const pharmaIds = idsByName(pharmas);
  return tableOf(text).flatMap((all, i): PasteRow[] => {
    const cells = all.slice(0, COLUMNS);
    if (all.every((cell) => !cell) || isHeader(cells)) return [];
    const wrong = (code: PasteCode): PasteRow[] => [{ row: i + 1, cells, code }];
    const [dealer = '', pharma = '', hospital = '', amount, verified = ''] = cells;
    if (amount === undefined || all.slice(COLUMNS).some(Boolean)) return wrong('columns_invalid');
    const [dealerId, ...otherDealers] = dealerIds.get(plain(dealer)) ?? [];
    if (!dealerId) return wrong('dealer_unknown');
    if (otherDealers.length) return wrong('dealer_ambiguous');
    const [pharmaId, ...otherPharmas] = pharmaIds.get(plain(pharma)) ?? [];
    if (!pharmaId) return wrong('pharma_unknown');
    if (otherPharmas.length) return wrong('pharma_ambiguous');
    const place = hospitalText(hospital);
    if (!place) return wrong('hospital_invalid');
    const won = AMOUNT.test(amount) ? Number(amount.replace(/[^\d]/g, '')) : NaN;
    if (!(won <= MAX_AMOUNT)) return wrong('amount_invalid');
    const checked = verified.toLowerCase().replace(/\s/g, '');
    if (!YES.has(checked) && !NO.has(checked)) return wrong('verified_invalid');
    return [{ row: i + 1, cells, input: { dealerId, pharmaId, hospital: place, amount: won, verified: YES.has(checked) } }];
  });
}

/** 금액 칸에 숫자 없이 칸 이름이 적힌 줄. 금액을 잘못 적은 줄(「없음」)은 머리글이 아니라 틀린 줄이다 */
const isHeader = ([, , , amount = '']: string[]) => /금액|처방액/.test(amount) && !/\d/.test(amount);

const plain = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

function idsByName(list: { id: string; name: string }[]) {
  const ids = new Map<string, string[]>();
  for (const { id, name } of list) ids.set(plain(name), [...(ids.get(plain(name)) ?? []), id]);
  return ids;
}

/** 탭과 줄바꿈으로 나눈 표. 엑셀은 탭이나 줄바꿈이 든 칸을 따옴표로 감싼다. 칸이 끝나는 자리에서 닫히지 않은 따옴표는 그냥 글자다 */
function tableOf(text: string): string[][] {
  const rows: string[][] = [[]];
  const cell = /(?:"([^"]*(?:""[^"]*)*)"|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/y;
  for (let found = cell.exec(text); found; found = cell.exec(text)) {
    const [, quoted, bare = '', end] = found;
    rows.at(-1)!.push((quoted?.replaceAll('""', '"') ?? bare).trim());
    if (!end) break;
    if (end !== '\t') rows.push([]);
  }
  return rows;
}
