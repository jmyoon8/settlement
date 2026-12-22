'use client';

import { ChevronRightIcon } from 'lucide-react';
import { Money } from '@/components/common/money';
import { COPY } from '@/components/copy';
import { cellOf, isZero, NUMERIC, Threshold, type ListProps } from '@/components/settlement/cells';
import type { Sort } from '@/lib/sort';
import { cn } from '@/lib/utils';

/**
 * 표가 다 들어가지 않는 폭에서 쓰는 카드. 이름·거래처·가장 중요한 금액만 두고, 나머지는 카드를 누르면 여는 상세에 있다.
 * 다른 칸으로 정렬하면 그 값도 한 줄 보인다. 안 보이는 값으로 늘어선 목록은 차례를 알 수 없다
 */
export function SettlementCards({ columns, rows, focus, showDealer, sort, onDetail }: ListProps & { sort: Sort[] }) {
  const main = columns.find((c) => c.key === focus);
  const extra = columns.filter((c) => sort.some((s) => s.key === c.key) && c.key !== focus && NUMERIC.has(c.key));
  return (
    <ul className="divide-y border-t">
      {rows.map((row, i) => (
        <li key={i}>
          <button type="button" onClick={() => onDetail(row)} className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors duration-150 -outline-offset-2! hover:bg-muted active:bg-accent">
            <span className="flex w-full items-center justify-between gap-2">
              <span className="min-w-0 truncate text-body-md font-bold">
                {showDealer && `${cellOf('dealerName', row)} · `}
                {cellOf('pharmaName', row)}
              </span>
              {/* 오른쪽 끝을 아래 금액 줄과 맞춘다. 충족은 바탕이 없어 안쪽 여백까지 없애야 글자가 끝에 닿는다 */}
              {'thresholdMet' in row && <Threshold met={row.thresholdMet === true} className={row.thresholdMet === true ? 'pr-0' : undefined} />}
            </span>
            {'hospitals' in row && <span className="w-full truncate text-muted-foreground">{cellOf('hospitals', row)}</span>}
            {extra.map((c) => (
              <span key={c.key} className="flex w-full justify-between gap-4 pr-5 tabular-nums">
                <span className="text-muted-foreground">{c.label}</span>
                {cellOf(c.key, row)}
              </span>
            ))}
            {main && (
              <span className="flex w-full items-center justify-between gap-4">
                <span className="text-muted-foreground">{main.label}</span>
                <span className={cn('flex items-center gap-1 text-heading-sm font-bold tabular-nums', isZero(row) && 'font-normal text-muted-foreground')}>
                  <span>
                    <Money text={cellOf(main.key, row)} />
                  </span>
                  <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                </span>
              </span>
            )}
            <span className="sr-only">{COPY.detail}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
