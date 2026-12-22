'use client';

import { useEffect, useState } from 'react';
import type { Place } from '@/lib/routes';
import { requestMonths } from '@/lib/settlement-api';

// 달을 넘기면 화면이 새로 그려진다. 앞에 받은 것을 먼저 보여 화살표가 꺼졌다 켜지지 않게 한다. 역할마다 다른 값이 아니다
let last: string[] = [];

/** 고를 수 있는 달. 이른 달이 먼저다. 받지 못하면 고를 달이 없는 것으로 둔다 */
export function useMonths({ role, dealerId }: Pick<Place, 'role' | 'dealerId'>): string[] {
  const [months, setMonths] = useState(last);
  useEffect(() => {
    const ctrl = new AbortController();
    requestMonths({ role, dealerId }, ctrl.signal)
      .then((found) => {
        last = found.map(({ month }) => month).toReversed();
        if (!ctrl.signal.aborted) setMonths(last);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [role, dealerId]);
  return months;
}
