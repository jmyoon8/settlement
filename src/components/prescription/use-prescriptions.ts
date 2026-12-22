'use client';

import { useEffect, useState } from 'react';
import { ENTRY } from '@/components/prescription/copy';
import { requestPrescriptions, type Prescriptions } from '@/lib/prescription-api';
import type { EntryView } from '@/lib/routes';

type Outcome = { data: Prescriptions | undefined; error?: string };

// 마지막에 받은 처방. 달을 바꾸거나 저장한 뒤 새로 받는 동안 보여 화면이 비었다 차는 깜빡임을 막는다
let last: Prescriptions | undefined;
/** 로그인 화면이 열리면 부른다. Next 가 숨겨 둔 앞 화면에도 금액이 남지 않는다(use-settlement.ts 의 forget 과 같다) */
export const forgetPrescriptions = () => {
  last = undefined;
};

/** 그 달의 처방. 새로 받다가 실패해도 이미 받은 그 달의 목록은 지우지 않는다. data 는 받는 동안 다른 달의 것일 수 있다 */
export function usePrescriptions({ role, dealerId, month }: EntryView) {
  const [tries, setTries] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    requestPrescriptions({ role, dealerId, month }, ctrl.signal)
      .then((data): Outcome => ({ data }))
      .catch((error: Error): Outcome => ({ data: last?.month === month ? last : undefined, error: error.message || ENTRY.error }))
      .then((result) => {
        if (ctrl.signal.aborted) return;
        last = result.data;
        setOutcome(result);
      });
    // 떠난 화면은 숨겨져 있다가 되살아난다. 떠날 때 비운다
    return () => {
      ctrl.abort();
      setOutcome(null);
    };
  }, [role, dealerId, month, tries]);
  return { data: outcome ? outcome.data : last, loading: !outcome, error: outcome?.error, reload: () => setTries((n) => n + 1) };
}
