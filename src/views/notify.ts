import type { SettlementView } from '../domain/policy.ts';
import { fieldLabel, monthText, won } from './format.ts';

/** 정산 알림 글: 상태를 먼저, 금액을 뒤에. 가린 결과의 합계만으로 쓴다 */
export function notificationText(view: SettlementView): string {
  const month = monthText(view.month);
  if (!view.rows.length) return `${month}에는 정산할 처방이 없습니다.`;
  const head = view.status === 'confirmed' ? `${month} 정산이 확정되었습니다` : `${month} 정산은 확정 전으로, 금액이 변경될 수 있습니다`;
  const parts = (['received', 'payout', 'companyMargin'] as const).flatMap((key) => {
    const total = view.totals[key];
    return total === undefined ? [] : [`${fieldLabel(key, view.role)} ${won(total)}`];
  });
  // 지급 기준 칸을 보는 역할에게만 있는 문장이다. 못 보는 역할의 줄에는 이 칸이 없어 세어지지 않는다
  const missed = view.rows.filter((row) => row.thresholdMet === false).length;
  return `${head}. ${parts.join(' · ')}.${missed ? ` 지급 기준 미충족으로 지급액이 없는 정산이 ${missed}건 있습니다.` : ''}`;
}
