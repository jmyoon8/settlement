'use client';

import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import type { Place } from '@/lib/routes';
import { requestMonths } from '@/lib/settlement-api';
import { monthAt } from '@/views/format';

// 달을 넘기면 화면이 새로 그려진다. 앞에 받은 것을 먼저 보여 화살표가 꺼졌다 켜지지 않게 한다. 계정이 바뀌면 페이지를 새로 열어 사라진다
let last: string[] = [];

/** 처방 담당은 처방이 아직 없는 달에도 첫 처방을 넣는다. 가장 이른 달부터 이번 달(한국 날짜)까지 빠짐없이 고르게 한다 */
function untilNow(months: string[]): string[] {
  const now = monthAt(new Date());
  const all = [...months];
  for (let month = months[0] ?? now; month <= now; month = dayjs(month).add(1, 'month').format('YYYY-MM')) all.push(month);
  return [...new Set(all)].sort();
}

/** 고를 수 있는 달. 이른 달이 먼저다. 받지 못하면 고를 달이 없는 것으로 둔다 */
export function useMonths({ role, dealerId }: Pick<Place, 'role' | 'dealerId'>): string[] {
  const [months, setMonths] = useState(last);
  useEffect(() => {
    const ctrl = new AbortController();
    requestMonths({ role, dealerId }, ctrl.signal)
      .then((found) => {
        const months = found.map(({ month }) => month).toReversed();
        last = role === 'prescriber' ? untilNow(months) : months;
        if (!ctrl.signal.aborted) setMonths(last);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [role, dealerId]);
  return months;
}
