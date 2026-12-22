'use client';

import { useRef } from 'react';
import { CheckIcon, ChevronRightIcon, TriangleAlertIcon } from 'lucide-react';
import { Money } from '@/components/common/money';
import { StatusBadge } from '@/components/common/status-badge';
import { ENTRY } from '@/components/prescription/copy';
import type { Entry } from '@/components/prescription/entries';
import { Clip } from '@/components/settlement/hint';
import { ListPager } from '@/components/settlement/pager';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { won } from '@/views/format';

type ListProps = {
  entries: Entry[];
  /** 방금 저장한 처방. 목록에서 어느 줄인지 보인다 */
  savedId: string | undefined;
  /** 없으면 확정한 달이라 읽기만 된다 */
  onEdit: ((entry: Entry) => void) | undefined;
};

const nameOf = (e: Entry) => `${e.dealer} ${e.pharma} ${e.hospital}`;

/** 눈에 띄어야 하는 미확인만 배지다. 폭이 같아 가운데에 두어도 아이콘과 글자가 위아래로 한 줄에 선다(정산 내역의 지급 기준과 같다) */
const Verified = ({ on, className }: { on: boolean; className?: string }) => (
  <StatusBadge tone={on ? 'quiet' : 'warning'} icon={on ? CheckIcon : TriangleAlertIcon} className={className}>
    {ENTRY.verifiedText(on)}
  </StatusBadge>
);
const SAME_WIDTH = 'min-w-[calc(2.375rem+2.625em)] justify-start';

/** 맞춤은 정산 표와 같다(사용자가 정함): 머리글은 모두 가운데, 내용은 짧은 자료는 가운데이고 길이가 제각각인 거래처만 왼쪽이다. 폭은 천억 원까지 꺾이지 않는 비율이다 */
const COLUMNS = [
  { label: ENTRY.dealer, className: 'w-[13%] pl-6' },
  { label: ENTRY.pharma, className: 'w-[15%]' },
  { label: ENTRY.hospital, className: '' },
  { label: ENTRY.amount, className: 'w-[22%]' },
  { label: ENTRY.verified, className: 'w-[13%]' },
];

export function EntryTable({ entries, savedId, onEdit }: ListProps) {
  const box = useRef<HTMLDivElement>(null);
  // 숫자의 폭이 모두 같아 가장 긴 글자가 가장 넓다
  const longest = entries.map((e) => won(e.amount)).reduce((max, text) => (text.length > max.length ? text : max), '');
  return (
    <div className="relative">
      <ListPager box={box} count={entries.length} />
      {/* 높이는 정산 표와 같다. 카드 아래 끝이 화면 아래에 맞고, 줄이 더 많으면 이 안에서 스크롤한다 */}
      <div ref={box} className="relative max-h-[max(24rem,calc(100dvh-17rem))] overflow-y-auto overscroll-y-contain rounded-b-xl">
        <table className="w-full table-fixed text-body-sm">
          <TableHeader className="sticky top-0 z-10 shadow-line">
            <TableRow className="bg-muted hover:bg-muted">
              {COLUMNS.map((c) => (
                <TableHead key={c.label} className={cn('h-10 px-4 text-center text-body-xs font-medium text-muted-foreground', c.className)}>
                  {c.label}
                </TableHead>
              ))}
              {onEdit && (
                <TableHead className="w-24">
                  <span className="sr-only">{ENTRY.edit}</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.id} className={cn('group h-11 border-t! border-b-0 hover:bg-muted', e.id === savedId && 'bg-accent')}>
                <TableCell className="px-4 py-0 pl-6 text-center font-bold">
                  <Clip text={e.dealer} />
                </TableCell>
                <TableCell className="px-4 py-0 text-center">
                  <Clip text={e.pharma} />
                </TableCell>
                <TableCell className="px-4 py-0">
                  <Clip text={e.hospital} />
                </TableCell>
                <TableCell className="px-4 py-0 text-center font-medium tabular-nums">
                  {/* 가장 긴 금액만큼의 덩어리를 칸 가운데에 두고 그 안에서 오른쪽에 맞춘다. 폭은 보이지도 읽히지도 않는 글자가 잡는다 */}
                  <span data-fit={longest} className="inline-block text-right before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-fit)/'']">
                    <Money text={won(e.amount)} />
                  </span>
                </TableCell>
                <TableCell className="px-4 py-0">
                  <div className="flex justify-center">
                    <Verified on={e.verified} className={SAME_WIDTH} />
                  </div>
                </TableCell>
                {onEdit && (
                  <TableCell className="py-0 pr-4 pl-0 text-right">
                    <button
                      type="button"
                      data-edit={e.id}
                      aria-label={ENTRY.editName(nameOf(e))}
                      onClick={() => onEdit(e)}
                      className="inline-flex h-control-sm items-center rounded-md px-2 text-body-xs font-medium text-muted-foreground transition-colors duration-150 group-hover:text-primary hover:bg-accent"
                    >
                      {ENTRY.edit}
                    </button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </table>
      </div>
    </div>
  );
}

/** 표가 들어가지 않는 폭의 카드. 칸이 다섯뿐이라 모두 보이고, 누르면 바로 수정한다 */
export function EntryCards({ entries, savedId, onEdit }: ListProps) {
  return (
    <ul className="divide-y border-t">
      {entries.map((e) => {
        const body = (
          <>
            <span className="flex w-full items-center justify-between gap-2">
              <span className="min-w-0 truncate text-body-md font-bold">
                {e.dealer} · {e.pharma}
              </span>
              <Verified on={e.verified} className={e.verified ? 'pr-0' : ''} />
            </span>
            <span className="w-full wrap-anywhere text-muted-foreground">{e.hospital}</span>
            <span className="flex w-full items-center justify-end gap-1 text-heading-sm font-bold tabular-nums">
              <span>
                <span className="sr-only">{ENTRY.amount} </span>
                <Money text={won(e.amount)} />
              </span>
              {onEdit && <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />}
            </span>
          </>
        );
        const look = cn('flex w-full flex-col gap-1 px-4 py-3 text-left', e.id === savedId && 'bg-accent');
        return (
          <li key={e.id}>
            {onEdit ? (
              <button type="button" data-edit={e.id} onClick={() => onEdit(e)} className={cn(look, 'transition-colors duration-150 -outline-offset-2! hover:bg-muted active:bg-accent')}>
                {body}
                <span className="sr-only">{ENTRY.edit}</span>
              </button>
            ) : (
              <div className={look}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
