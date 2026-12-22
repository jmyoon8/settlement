'use client';

import { LoadError, LoadStatus } from '@/components/common/load-state';
import { Money } from '@/components/common/money';
import { MonthPicker } from '@/components/common/month-picker';
import { ConfirmBadge } from '@/components/common/status-badge';
import { TopButton } from '@/components/common/top-button';
import { useSettlement } from '@/components/common/use-settlement';
import { COPY, STATUS } from '@/components/copy';
import { card, main } from '@/components/styles';
import { Skeleton } from '@/components/ui/skeleton';
import type { View } from '@/lib/routes';
import type { Panel } from '@/lib/settlement-api';
import { cn } from '@/lib/utils';
import { won } from '@/views/format';

/** 자료가 오기 전의 회색 자리. 온 뒤에 밀리지 않게 작은 타일 수를 맞춘다 */
const SMALL_TILES = { owner: 3, accountant: 2, viewer: 1, dealer: 2 };

/** 역할별 대시보드: 가장 중요한 금액 하나를 크게, 나머지는 작게, 그 아래에 어디서 온 금액인지 막대로 보인다 */
export function DashboardScreen({ view }: { view: View }) {
  const { role } = view;
  const { data, loading, error, retry } = useSettlement('dashboard', view);
  if (error) return <LoadError role={role} message={error} onRetry={retry} />;

  const [hero, ...tiles] = data?.tiles ?? [];
  return (
    <main data-role={role} aria-busy={loading} className={main}>
      <LoadStatus count={data?.count} loading={loading} />
      <div className="flex flex-col gap-3 px-4 pt-4 sm:px-0 sm:pt-0 lg:h-control-sm lg:flex-row lg:items-center lg:justify-between">
        {/* 휴대폰에서는 배지 아래에 설명을 둔다. 자료가 오기 전에도 그만큼 비워 둬 아래가 밀리지 않는다 */}
        <p className={cn('order-last flex flex-col items-start gap-2 text-body-xs text-muted-foreground sm:min-h-6 sm:flex-row sm:items-center lg:order-none', role === 'dealer' ? 'min-h-23' : 'min-h-13')}>
          {data && (
            <>
              <ConfirmBadge status={data.status} />
              {STATUS[data.status].desc(data.confirmedAt)}
            </>
          )}
        </p>
        <MonthPicker view={view} />
      </div>
      <section aria-label="이 달 요약" className={cn(card, 'overflow-hidden lg:flex')}>
        <div className="flex h-32 flex-col justify-center bg-primary px-4 text-primary-foreground lg:w-2/5 lg:px-6">
          <p className="font-medium">{hero?.label ?? <>&nbsp;</>}</p>
          <p className="text-heading-lg font-bold whitespace-nowrap">{hero ? <Money text={hero.text} /> : <>&nbsp;</>}</p>
        </div>
        <dl className="grid flex-1 grid-cols-1 divide-y sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:divide-x sm:divide-y-0">
          {Array.from({ length: data ? tiles.length : SMALL_TILES[role] }, (_, i) => (
            <div key={i} className="flex min-h-12 items-center justify-between gap-4 px-4 sm:min-h-24 sm:flex-col sm:items-start sm:justify-center sm:gap-1 lg:px-6">
              <dt className="text-body-xs whitespace-nowrap text-muted-foreground">{tiles[i]?.label ?? <Skeleton className="h-5 w-20" />}</dt>
              <dd className="text-heading-sm font-bold whitespace-nowrap">{tiles[i] ? <Money text={tiles[i].text} /> : <Skeleton className="h-7 w-28" />}</dd>
            </div>
          ))}
        </dl>
      </section>
      {/* 딜러별은 줄이 많아 넓게, 제약사별은 좁게 둔다. 딜러의 두 칸은 같은 제약사를 견주는 것이라 폭이 같다 */}
      <div className={cn('grid items-start gap-4', role === 'dealer' ? 'lg:grid-cols-2' : 'lg:grid-cols-[3fr_2fr]')}>
        {data ? data.panels.map((p) => <BarPanel key={p.title} panel={p} />) : [role === 'dealer' ? 4 : 10, role === 'dealer' ? 4 : 6].map((lines, i) => <BarPanel key={i} lines={lines} />)}
      </div>
      <TopButton className="lg:hidden" />
    </main>
  );
}

/** 금액을 길이로 견준다. 가장 큰 막대만 강조색이다. 값이 막대 옆에 모두 적혀 있어 색이나 길이를 못 봐도 읽힌다 */
function BarPanel({ panel, lines = 0 }: { panel?: Panel; lines?: number }) {
  const max = Math.max(1, ...(panel?.bars.map((b) => b.amount) ?? []));
  return (
    <section className={cn(card, 'flex flex-col gap-3 p-4 lg:p-6')}>
      <h2 className="h-7 text-body-md font-bold whitespace-nowrap">{panel?.title ?? <Skeleton className="h-6 w-28" />}</h2>
      <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-1">
        {panel
          ? panel.bars.map((b, i) => (
              <li key={i} className="col-span-3 grid h-8 grid-cols-subgrid items-center whitespace-nowrap">
                <span className={cn(b.amount === 0 && 'text-muted-foreground')}>{b.label}</span>
                <span aria-hidden="true" className="h-2">
                  <span className={cn('block h-full rounded-r-sm', b.amount === max ? 'bg-primary' : 'bg-bar')} style={{ width: `${(Math.max(0, b.amount) / max) * 100}%` }} />
                </span>
                <span className={cn('text-right tabular-nums', b.amount === 0 ? 'text-muted-foreground' : b.amount === max ? 'font-bold' : 'font-medium')}>
                  <Money text={won(b.amount)} />
                </span>
              </li>
            ))
          : Array.from({ length: lines }, (_, i) => (
              <li key={i} aria-hidden="true" className="col-span-3 flex h-8 items-center">
                <Skeleton className="h-4 w-full" />
              </li>
            ))}
        {panel?.bars.length === 0 && <li className="col-span-3 py-6 text-center text-muted-foreground">{COPY.empty.title}</li>}
      </ul>
    </section>
  );
}
