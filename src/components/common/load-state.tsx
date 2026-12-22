'use client';

import { COPY } from '@/components/copy';
import { card, main, primaryButton } from '@/components/styles';
import type { Role } from '@/lib/routes';
import { cn } from '@/lib/utils';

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
        <p className="font-medium text-destructive">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className={cn(primaryButton, 'h-control px-6')}
        >
          {COPY.retry}
        </button>
      </div>
    </main>
  );
}
