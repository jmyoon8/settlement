'use client';

import { useEffect, useState } from 'react';
import { COPY } from '@/components/copy';
import { requestDashboard, requestSettlement, type Dashboard, type Query, type Settlement } from '@/lib/settlement-api';

type Answer = { settlement: Settlement; dashboard: Dashboard };
type Kind = keyof Answer;
type Outcome<K extends Kind> = { data?: Answer[K]; error?: string };

const REQUEST: { [K in Kind]: (view: Query, signal: AbortSignal) => Promise<Answer[K]> } = { settlement: requestSettlement, dashboard: requestDashboard };

// 탭마다 마지막에 받은 값. 달·딜러·탭을 바꿀 때 새 자료가 올 때까지 보여 화면이 비었다 차는 깜빡임을 막는다.
// 계정이 바뀌면 페이지를 새로 열어 사라지므로 다른 역할에게 남지 않는다
const last: { [K in Kind]?: Answer[K] | undefined } = {};
/** 로그인이 끝나 로그인 화면으로 오면 부른다. Next 가 숨겨 둔 앞 화면에도 금액이 남지 않는다 */
export const forget = () => {
  last.settlement = undefined;
  last.dashboard = undefined;
};

/** 대시보드와 정산 내역이 자기 API 를 부르는 훅. 불러오는 중과 오류의 모양은 load-state.tsx 에 있다 */
export function useSettlement<K extends Kind>(kind: K, { role, dealerId, month, filter = '' }: Query) {
  const [tries, setTries] = useState(0);
  const [outcome, setOutcome] = useState<Outcome<K> | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    REQUEST[kind]({ role, dealerId, month, filter }, ctrl.signal)
      .then((data): Outcome<K> => ({ data }))
      .catch((error: Error): Outcome<K> => ({ error: error.message || COPY.error }))
      .then((result) => {
        if (ctrl.signal.aborted) return;
        last[kind] = result.data;
        setOutcome(result);
      });
    // Next 는 떠난 화면을 숨겨 두었다가 되살린다. 떠날 때 자료를 비워 숨은 화면에도 남지 않게 한다
    return () => {
      ctrl.abort();
      setOutcome(null);
    };
  }, [kind, role, dealerId, month, filter, tries]);
  return { data: outcome ? outcome.data : last[kind], loading: !outcome, error: outcome?.error, retry: () => setTries((n) => n + 1) };
}
