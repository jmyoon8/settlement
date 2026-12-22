'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { LinkPending } from '@/components/link-pending';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { hrefOf, MONTHS, type View } from '@/lib/routes';
import { cn } from '@/lib/utils';
import { monthText } from '@/views/format';

const trigger =
  'flex h-full items-center justify-center gap-1 text-body-xs font-medium whitespace-nowrap transition-colors duration-150 -outline-offset-2! hover:bg-accent';
const yearButton = 'flex size-control items-center justify-center rounded-md transition-colors duration-150 hover:bg-accent';

/** 달 고르기. 고르면 주소가 바뀌고, 목록의 조건(search)은 그대로 들고 간다. 다른 조건은 필터 창(filter-dialog.tsx)에 있다 */
export function Filters({ view, search = '', className }: { view: View; search?: string; className?: string }) {
  return (
    <div
      role="group"
      aria-label="정산 월"
      className={cn('flex h-control-sm items-center divide-x divide-input overflow-hidden rounded-md border border-input bg-card', className)}
    >
      <MonthFilter view={view} search={search} />
    </div>
  );
}

function MonthFilter({ view, search }: { view: View; search: string }) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(0);
  const at = MONTHS.indexOf(view.month);
  const hrefAt = (month: string) => hrefOf({ ...view, month }) + (search && `?${search}`);
  const to = (month: string | undefined) => (at >= 0 && month ? hrefAt(month) : null);

  return (
    <div className="flex h-full min-w-0 flex-1 items-center lg:flex-none">
      <StepLink href={to(MONTHS[at - 1])} label="이전 달" icon={ChevronLeftIcon} />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setYear(dayjs(view.month).year());
          setOpen(next);
        }}
      >
        <PopoverTrigger className={cn(trigger, 'min-w-0 flex-1 px-0 lg:w-32 lg:px-2 lg:flex-none')} aria-label={`달 고르기, 지금 ${monthText(view.month)}`}>
          <CalendarIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          <span className="tabular-nums">{monthText(view.month)}</span>
        </PopoverTrigger>
        <PopoverContent data-role={view.role} sideOffset={8} className="w-72 gap-2 rounded-xl p-3 shadow-pop">
          <div className="flex items-center justify-between">
            <button type="button" aria-label="이전 해" onClick={() => setYear(year - 1)} className={yearButton}>
              <ChevronLeftIcon aria-hidden="true" className="size-5" />
            </button>
            <p aria-live="polite" className="text-body-md font-bold tabular-nums">
              {year}년
            </p>
            <button type="button" aria-label="다음 해" onClick={() => setYear(year + 1)} className={yearButton}>
              <ChevronRightIcon aria-hidden="true" className="size-5" />
            </button>
          </div>
          <ul className="grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const month = dayjs(`${year}-01`).add(i, 'month').format('YYYY-MM');
              const active = month === view.month;
              const cell = 'flex h-control items-center justify-center rounded-md text-body-sm tabular-nums';
              return (
                <li key={month}>
                  {MONTHS.includes(month) ? (
                    <Link
                      href={hrefAt(month)}
                      onClick={() => setOpen(false)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        cell,
                        'font-bold transition-colors duration-150',
                        active ? 'bg-primary text-primary-foreground' : 'bg-accent text-primary hover:bg-primary/15',
                      )}
                    >
                      {i + 1}월
                    </Link>
                  ) : (
                    <span className={cn(cell, 'text-muted-foreground opacity-60')}>
                      {i + 1}월<span className="sr-only"> 자료 없음</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
      <StepLink href={to(MONTHS[at + 1])} label="다음 달" icon={ChevronRightIcon} />
    </div>
  );
}

// 달을 넘기면 화면이 새로 그려진다. 방금 누른 화살표를 기억했다가 새 화면의 같은 화살표로 초점을 옮긴다
let pressed = '';

function StepLink({ href, label, icon: Icon }: { href: string | null; label: string; icon: typeof ChevronLeftIcon }) {
  const pathname = usePathname();
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (pressed !== label) return;
    pressed = '';
    ref.current?.focus({ preventScroll: true });
  }, [label]);
  const size = 'flex h-full w-control-sm shrink-0 items-center justify-center';
  return (
    // 갈 달이 없어도 같은 링크로 둔다. 요소가 바뀌면 방금 누른 키보드 초점이 사라진다
    <Link
      ref={ref}
      onClick={() => {
        if (href) pressed = label;
      }}
      href={href ?? pathname}
      aria-label={href ? label : `${label} 없음`}
      aria-disabled={!href}
      className={cn(size, 'transition-colors duration-150 -outline-offset-2!', href ? 'hover:bg-accent' : 'cursor-default text-border-strong')}
    >
      <Icon aria-hidden="true" className="size-4" />
      <LinkPending />
    </Link>
  );
}
