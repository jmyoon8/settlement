'use client';

import { useRef } from 'react';
import { CheckIcon, ChevronRightIcon, TriangleAlertIcon } from 'lucide-react';
import { ColumnHandles, NumberBlock, type HandleColumn } from '@/components/common/column-handles';
import { Clip } from '@/components/common/hint';
import { Money } from '@/components/common/money';
import { ListPager } from '@/components/common/pager';
import { StatusBadge } from '@/components/common/status-badge';
import { ENTRY } from '@/components/prescription/copy';
import type { Entry } from '@/components/prescription/entries';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { won } from '@/views/format';

type ListProps = {
  entries: Entry[];
  /** 방금 저장한 처방. 목록에서 어느 줄인지 보인다 */
  savedIds: ReadonlySet<string>;
  /** 없으면 확정한 달이라 읽기만 된다 */
  onEdit: ((entry: Entry) => void) | undefined;
};

const nameOf = (e: Entry) => `${e.dealer} ${e.pharma} ${e.hospital}`;

/** 눈에 띄어야 하는 미확인만 배지다. 폭이 같아 가운데에 두어도 아이콘과 글자가 위아래로 한 줄에 선다(정산 내역의 지급 기준과 같다) */
export const Verified = ({ on, className }: { on: boolean; className?: string }) => (
  <StatusBadge tone={on ? 'quiet' : 'warning'} icon={on ? CheckIcon : TriangleAlertIcon} className={className}>
    {ENTRY.verifiedText(on)}
  </StatusBadge>
);
export const SAME_WIDTH = 'min-w-[calc(2.375rem+2.625em)] justify-start';

/** 칸마다 내용에 필요한 너비(rem). 쓰는 법은 정산 표와 같고, 이름이 긴 거래처가 남는 폭을 더 가진다 */
function widthsOf(entries: Entry[]): HandleColumn[] {
  // 숫자의 폭이 모두 같아 가장 긴 글자가 가장 넓다
  const longest = entries.map((e) => won(e.amount)).reduce((max, text) => (text.length > max.length ? text : max), '');
  const fit = (
    <span className="font-medium">
      <Money text={longest} />
    </span>
  );
  return [
    { key: 'dealer', label: ENTRY.dealer, width: 3, min: 2.5, grow: 1 },
    { key: 'pharma', label: ENTRY.pharma, width: 4.25, min: 2.5, grow: 1 },
    { key: 'hospital', label: ENTRY.hospital, width: 8, min: 2.5, grow: 2 },
    { key: 'amount', label: ENTRY.amount, width: 6.25, min: 3, grow: 1, fit },
    { key: 'verified', label: ENTRY.verified, width: 4.5, min: 4.5, grow: 1 },
    // 확정한 달에도 빈 칸으로 둔다. 칸의 수가 달마다 다르면 바꿔 둔 너비를 잃는다
    { key: 'edit', label: ENTRY.edit, width: 3, min: 3, grow: 0 },
  ];
}
/** 경계 양쪽의 여백은 모든 칸이 같다(ColumnHandles 가 정한다). 첫 칸의 왼쪽만 카드의 안쪽 여백과 맞춘다 */
const PAD = 'px-(--cell-pad,1rem) py-0';

/** 맞춤은 정산 표와 같다(사용자가 정함): 머리글은 모두 가운데, 내용은 짧은 자료는 가운데이고 길이가 제각각인 거래처만 왼쪽이다 */
export function EntryTable({ entries, savedIds, onEdit, widthKey }: ListProps & { widthKey: string }) {
  const box = useRef<HTMLDivElement>(null);
  const columns = widthsOf(entries);
  return (
    <div className="relative">
      <ListPager box={box} count={entries.length} />
      <ColumnHandles storageKey={widthKey} columns={columns} />
      {/* 높이는 정산 표와 같다. 카드 아래 끝이 화면 아래에 맞고, 줄이 더 많으면 이 안에서 스크롤한다 */}
      <div ref={box} className="relative max-h-[max(24rem,calc(100dvh-17rem))] overflow-y-auto overscroll-y-contain rounded-b-xl">
        <table className="w-full table-fixed text-body-sm">
          {/* 너비는 ColumnHandles 가 적는다 */}
          <colgroup>
            {columns.map((c) => (
              <col key={c.key} />
            ))}
          </colgroup>
          <TableHeader className="sticky top-0 z-10 shadow-line">
            <TableRow className="bg-muted hover:bg-muted">
              {columns.slice(0, -1).map((c, i) => (
                <TableHead key={c.key} className={cn(PAD, 'h-10 text-center text-body-xs font-medium text-muted-foreground', i === 0 && 'pl-6')}>
                  {c.label}
                </TableHead>
              ))}
              {onEdit ? (
                <TableHead className="h-10">
                  <span className="sr-only">{ENTRY.edit}</span>
                </TableHead>
              ) : (
                <td />
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.id} className={cn('group h-11 border-t! border-b-0 hover:bg-muted', savedIds.has(e.id) && 'bg-accent')}>
                <TableCell className={cn(PAD, 'pl-6 text-center font-bold')}>
                  <Clip text={e.dealer} />
                </TableCell>
                <TableCell className={cn(PAD, 'text-center')}>
                  <Clip text={e.pharma} />
                </TableCell>
                <TableCell className={PAD}>
                  <Clip text={e.hospital} />
                </TableCell>
                <TableCell className={cn(PAD, 'text-center font-medium tabular-nums')}>
                  <NumberBlock of="amount">
                    <Money text={won(e.amount)} />
                  </NumberBlock>
                </TableCell>
                <TableCell className={PAD}>
                  <div className="flex justify-center">
                    <Verified on={e.verified} className={SAME_WIDTH} />
                  </div>
                </TableCell>
                <TableCell className="py-0 pr-[calc(1rem-var(--scrollbar,0px))] pl-0 text-right">
                  {onEdit && (
                    <button
                      type="button"
                      data-edit={e.id}
                      aria-label={ENTRY.editName(nameOf(e))}
                      onClick={() => onEdit(e)}
                      className="inline-flex h-control-sm items-center rounded-md px-2 text-body-xs font-medium text-muted-foreground transition-colors duration-150 group-hover:text-primary hover:bg-accent"
                    >
                      {ENTRY.edit}
                    </button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </table>
      </div>
    </div>
  );
}

/** 표가 들어가지 않는 폭의 카드. 칸이 다섯뿐이라 모두 보이고, 누르면 바로 수정한다 */
export function EntryCards({ entries, savedIds, onEdit }: ListProps) {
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
        const look = cn('flex w-full flex-col gap-1 px-4 py-3 text-left', savedIds.has(e.id) && 'bg-accent');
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
