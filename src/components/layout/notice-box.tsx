'use client';

import { useEffect, useState } from 'react';
import { BellIcon, ChevronDownIcon, TriangleAlertIcon } from 'lucide-react';
import { Money } from '@/components/common/money';
import { ConfirmBadge } from '@/components/common/status-badge';
import { COPY, STATUS } from '@/components/copy';
import { headerButton } from '@/components/styles';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import type { View } from '@/lib/routes';
import { requestDashboard, requestMonths, type Dashboard } from '@/lib/settlement-api';
import { cn } from '@/lib/utils';
import { monthText } from '@/views/format';

/** 알림을 보이는 최근 달의 수 */
const RECENT = 6;

/** 알림함: 지금 역할이 받을 알림을 달별로 모은다. 금액은 API 가 그 역할에 맞춰 준 것이다 */
export function NoticeBox({ role, dealerId }: Pick<View, 'role' | 'dealerId'>) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={COPY.notice.title}
        className={cn(headerButton, 'aria-expanded:text-header-foreground')}
      >
        <BellIcon aria-hidden="true" className="size-5" />
      </PopoverTrigger>
      <PopoverContent data-role={role} align="end" sideOffset={8} className="w-80 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-xl p-0 text-body-sm shadow-pop">
        <PopoverTitle className="px-4 py-3 text-body-md font-bold">{COPY.notice.title}</PopoverTitle>
        {/* 열려 있을 때만 있으므로 닫거나 역할을 바꾸면 내용이 남지 않는다 */}
        <NoticeList role={role} dealerId={dealerId} />
      </PopoverContent>
    </Popover>
  );
}

function NoticeList({ role, dealerId }: Pick<View, 'role' | 'dealerId'>) {
  const [notices, setNotices] = useState<Dashboard[] | 'error' | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    requestMonths({ role, dealerId }, ctrl.signal)
      .then((months) => Promise.all(months.slice(0, RECENT).map(({ month }) => requestDashboard({ role, dealerId, month }, ctrl.signal))))
      .catch(() => 'error' as const)
      .then((result) => {
        if (!ctrl.signal.aborted) setNotices(result);
      });
    return () => ctrl.abort();
  }, [role, dealerId]);

  if (notices === 'error') return <p role="alert" className="border-t p-4 text-destructive">{COPY.notice.error}</p>;
  if (!notices)
    return (
      <div aria-hidden="true" className="divide-y border-t">
        {[1, 2].map((row) => (
          <div key={row} className="flex h-12 items-center px-4">
            <Skeleton className="h-5 w-full" />
          </div>
        ))}
      </div>
    );
  return (
    <div className="divide-y border-t">
      {notices.map((n, i) => (
        <Notice key={n.month} notice={n} open={i === 0} />
      ))}
    </div>
  );
}

/** 한 달의 알림. 접은 줄에는 몇 월이 어떤 상태인지, 펼치면 금액이 있다. 같은 name 이라 한 번에 하나만 펼쳐진다 */
function Notice({ notice: { month, status, confirmedAt, count, focus, notice }, open }: { notice: Dashboard; open: boolean }) {
  return (
    <details name="notice" open={open} className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 transition-colors duration-150 -outline-offset-2! hover:bg-accent [&::-webkit-details-marker]:hidden">
        <span className="font-bold whitespace-nowrap tabular-nums">{monthText(month)}</span>
        {count > 0 && <ConfirmBadge status={status} />}
        <ChevronDownIcon aria-hidden="true" className="ml-auto size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        <p className="text-body-xs text-muted-foreground">{count ? STATUS[status].desc(confirmedAt) : COPY.empty.title}</p>
        {count > 0 && (
          <dl className="flex flex-col gap-1 rounded-lg bg-muted p-3">
            {/* 응답에 있는 합계만 쓴다. 못 보는 금액은 줄도 생기지 않는다 */}
            {notice.amounts.map((c) => (
                <div key={c.key} className="flex items-baseline justify-between gap-4 whitespace-nowrap">
                  <dt className="text-muted-foreground">{c.label}</dt>
                  <dd className={cn('tabular-nums', c.key === focus ? 'font-bold text-primary' : 'font-medium')}>
                    <Money text={c.text} />
                  </dd>
                </div>
              ))}
          </dl>
        )}
        {!!notice.missed && (
          <p className="flex items-center gap-1 text-body-xs text-warning">
            <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
            {COPY.notice.missed(notice.missed)}
          </p>
        )}
      </div>
    </details>
  );
}
