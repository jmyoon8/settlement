import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import type { Role, SettlementRow } from '../domain/types.ts';

dayjs.extend(utc);

export const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;
/** bp → 퍼센트 글자(4500 → 45%, 3725 → 37.25%) */
export const percent = (bp: number) => `${(bp / 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}%`;

const FIELD_LABEL: Record<keyof SettlementRow, string> = {
  dealerId: '딜러 ID',
  dealerName: '딜러',
  pharmaName: '제약사',
  hospitals: '거래처',
  prescriptionAmount: '처방 금액',
  excludedAmount: '제외 금액',
  minimumAmount: '최소 정산 금액',
  excludedHospitals: '제외 거래처',
  thresholdMet: '지급 기준',
  receivedRateBp: '제약사 수수료율',
  received: '받은 수수료',
  dealerRateBp: '딜러 수수료율',
  payout: '딜러 지급액',
  companyMargin: '회사 수익',
};

/** 보는 사람에게 맞춘 칸 이름. 같은 돈도 딜러에게는 「받을 금액」이다. 화면·CSV·근거·알림이 모두 이것을 쓴다 */
export const fieldLabel = (field: keyof SettlementRow, role: Role) => (field === 'payout' && role === 'dealer' ? '받을 금액' : FIELD_LABEL[field]);

/** 2026-11 → 2026년 11월 */
export const monthText = (month: string) => dayjs(month).format('YYYY년 M월');
/** 시각 → 12월 13일. 보는 사람의 컴퓨터와 상관없이 늘 한국 날짜다 */
export const dayText = (at: string) => dayjs(at).utcOffset(9 * 60).format('M월 D일');
/** 그 시각의 한국 달(2026-12) */
export const monthAt = (at: Date) => dayjs(at).utcOffset(9 * 60).format('YYYY-MM');

const HOSPITAL_LENGTH = 100;
/**
 * 거래처 이름을 저장할 모양으로. 쓸 수 없는 이름이면 null 이다. 화면과 서버가 같은 규칙을 쓴다.
 * 한글을 풀어 쓴 글자로 보내는 기기가 있어 모아 둔다. 안 그러면 같은 거래처가 둘로 보인다. 보이지 않는 글자와 DB 에 담을 수 없는 글자는 받지 않는다.
 */
export function hospitalText(typed: string): string | null {
  const name = typed.normalize('NFC').trim();
  return name && name.length <= HOSPITAL_LENGTH && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name) ? name : null;
}

/** 칸 값을 사람이 읽는 글자로 — CSV·화면이 같은 글자를 쓴다 */
export function cellText(field: keyof SettlementRow, value: unknown): string {
  if (value === undefined) return '';
  switch (field) {
    case 'hospitals':
    case 'excludedHospitals':
      return (value as string[]).join(', ');
    case 'thresholdMet':
      return value ? '충족' : '미충족';
    case 'receivedRateBp':
    case 'dealerRateBp':
      return percent(value as number);
    case 'prescriptionAmount':
    case 'excludedAmount':
    case 'minimumAmount':
    case 'received':
    case 'payout':
    case 'companyMargin':
      return won(value as number);
    default:
      return String(value);
  }
}

export const STATUS_LABEL = { draft: '확정 전', confirmed: '확정' } as const;
