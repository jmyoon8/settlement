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

/** 칸 값을 사람이 읽는 글자로 — CSV·화면이 같은 글자를 쓴다 */
export function cellText(field: keyof SettlementRow, value: unknown): string {
  if (value === undefined) return '';
  switch (field) {
    case 'hospitals':
      return (value as string[]).join(', ');
    case 'thresholdMet':
      return value ? '충족' : '미충족';
    case 'receivedRateBp':
    case 'dealerRateBp':
      return percent(value as number);
    case 'prescriptionAmount':
    case 'received':
    case 'payout':
    case 'companyMargin':
      return won(value as number);
    default:
      return String(value);
  }
}

export const STATUS_LABEL = { draft: '확정 전', confirmed: '확정' } as const;
