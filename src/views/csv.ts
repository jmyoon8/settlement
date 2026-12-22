import type { SettlementView } from '../domain/policy.ts';
import { basisSentence } from './basis.ts';
import { cellText, fieldLabel, STATUS_LABEL, won } from './format.ts';

/** 엑셀 내려받기(CSV). 엑셀이 한글을 깨지 않게 BOM 을 앞에 붙인다. 가린 결과만 받는다 */
export function toCsv(view: SettlementView): string {
  const header = [...view.fields.map((f) => fieldLabel(f, view.role)), '계산 근거'];
  const lines = [header];
  for (const row of view.rows) lines.push([...view.fields.map((f) => cellText(f, row[f])), basisSentence(row, view.role)]);
  const totalCells = view.fields.map((f, i) => {
    const total = view.totals[f as keyof typeof view.totals];
    if (total !== undefined) return won(total);
    return i === 0 ? '합계' : '';
  });
  if (view.rows.length) lines.push([...totalCells, '']);
  lines.push([`${view.month} · ${STATUS_LABEL[view.status]}`]);
  return `﻿${lines.map((cells) => cells.map(escape).join(',')).join('\r\n')}\r\n`;
}

/** 쉼표·따옴표·줄바꿈을 감싸고, 수식으로 읽힐 첫 글자(= + - @ 탭 줄바꿈)는 앞에 ' 를 붙여 엑셀 수식 주입을 막는다 */
function escape(cell: string): string {
  const safe = /^[=+\-@\t\r\n]/.test(cell) ? `'${cell}` : cell;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
