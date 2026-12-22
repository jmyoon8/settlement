'use client';

import { useEffect, useState } from 'react';
import { COPY } from '@/components/copy';
import type { Role } from '@/lib/routes';
import { requestDashboard, requestSettlement, type Dashboard, type Query, type Settlement } from '@/lib/settlement-api';
import { cn } from '@/lib/utils';

// 대시보드와 정산 내역이 함께 쓰는 것: 자기 API 를 부르고, 불러오는 중과 오류를 같은 모양으로 보인다

// 휴대폰에서는 카드가 화면 끝까지 찬다. 카드 안에 여백이 있어서 바깥 여백을 또 두면 금액 자리만 좁아진다
export const card = 'border-y bg-card sm:rounded-xl sm:border sm:shadow-card';
export const main = 'mx-auto flex w-full max-w-page flex-1 flex-col gap-4 pb-20 text-body-sm sm:px-4 sm:pt-4 lg:px-12 lg:py-6';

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

/** 화면 맨 위의 얇은 로딩바. 금방 끝나는 일에는 보이지 않게 조금 늦게 나타난다(globals.css) */
export const LoadingBar = () => <span aria-hidden="true" className="loading-bar" />;

export const LoadStatus = ({ count, loading }: { count: number | undefined; loading: boolean }) => (
  <>
    <p role="status" className="sr-only">
      {count !== undefined && !loading ? COPY.loaded(count) : COPY.loading}
    </p>
    {loading && <LoadingBar />}
  </>
);

export function LoadError({ role, message, onRetry }: { role: Role; message: string; onRetry: () => void }) {
  return (
    <main data-role={role} className={main}>
      <div role="alert" className={cn(card, 'flex flex-col items-center gap-4 p-8 text-center')}>
        <p className="font-semibold break-keep text-destructive">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="h-control rounded-lg bg-primary px-6 font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {COPY.retry}
        </button>
      </div>
    </main>
  );
}
