import { CheckIcon, TriangleAlertIcon } from 'lucide-react';
import { StatusBadge } from '@/components/common/status-badge';
import type { Cell, Row } from '@/lib/settlement-api';
import { cellText } from '@/views/format';

// 표, 카드, 상세 창, 필터 창이 칸을 똑같이 다루게 하는 것

/** 표와 카드가 함께 받는 것 */
export type ListProps = {
  columns: Cell[];
  rows: Row[];
  /** 그 역할에게 가장 중요한 칸 */
  focus: string;
  /** 자기 것만 보는 딜러에게는 이름을 되풀이하지 않는다 */
  showDealer: boolean;
  /** 검색이나 필터를 썼는지. 합계가 전체의 것인지 찾은 줄의 것인지 이름에 밝힌다 */
  found: boolean;
  onDetail: (row: Row) => void;
};

export const NUMERIC = new Set(['excludedAmount', 'prescriptionAmount', 'received', 'payout', 'companyMargin', 'receivedRateBp', 'dealerRateBp']);
/** 표의 맞춤은 여기서만 정한다(사용자가 정함). 짧은 자료는 가운데, 길이가 제각각이고 「…」로 줄이는 거래처만 왼쪽이다. 머리글은 모두 가운데다 */
export const alignOf = (key: string) => (key === 'hospitals' ? 'text-left' : 'text-center');
export const cellOf = (key: string, row: Row) => cellText(key as Parameters<typeof cellText>[0], row[key]);
/** 정산 하나의 이름. 한 달에 딜러와 제약사마다 정산은 하나다. 순번은 조건이나 정렬이 바뀌면 다른 정산을 가리킨다 */
export const rowKey = (row: Row) => `${row.dealerId}/${row.pharmaName}`;
export const isZero = (row: Row) => row.payout === 0;
/** 이름표로 쓸 칸. 딜러 ID 는 이름이 대신하고, 딜러 본인에게는 자기 이름을 되풀이하지 않는다 */
export const shownColumns = (columns: Cell[], showDealer: boolean) => columns.filter((c) => c.key !== 'dealerId' && (showDealer || c.key !== 'dealerName'));

/** 눈에 띄어야 하는 미충족만 배지다. 충족은 바탕 없이 아이콘과 글자만 둔다. 둘은 아이콘과 글자로도 구분된다 */
export const Threshold = ({ met, className }: { met: boolean; className?: string | undefined }) => (
  <StatusBadge tone={met ? 'quiet' : 'warning'} icon={met ? CheckIcon : TriangleAlertIcon} className={className}>
    {cellText('thresholdMet', met)}
  </StatusBadge>
);
