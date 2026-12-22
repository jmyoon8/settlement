'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon, CircleCheckIcon, ClockIcon, TriangleAlertIcon } from 'lucide-react';
import { COPY, HELP } from '@/components/copy';
import { Clip, Hint } from '@/components/hint';
import { Pager } from '@/components/pager';
import { Badge } from '@/components/ui/badge';
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Cell, Row } from '@/lib/settlement-api';
import { nextSort, type Sort } from '@/lib/sort';
import { cn } from '@/lib/utils';
import { cellText, won } from '@/views/format';

type ListProps = {
  columns: Cell[];
  rows: Row[];
  /** 그 역할에게 가장 중요한 칸 */
  focus: string;
  /** 자기 것만 보는 딜러에게는 이름을 되풀이하지 않는다 */
  showDealer: boolean;
  /** 검색이나 필터를 썼는지. 합계가 전체의 것인지 찾은 줄의 것인지 이름에 밝힌다 */
  found: boolean;
  onDetail: (index: number) => void;
};

const detailButton = 'inline-flex h-control-sm items-center rounded-md px-2 text-body-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 group-hover:text-primary hover:bg-accent';

const NUMERIC = new Set(['prescriptionAmount', 'received', 'payout', 'companyMargin', 'receivedRateBp', 'dealerRateBp']);
/** 금액은 「…」로 줄이지 않는다. 숫자가 잘리면 다른 금액으로 읽힌다. 자리가 모자라면 줄을 바꾼다 */
const MONEY = 'whitespace-normal wrap-anywhere';
/** 참고로만 보는 칸 */
const QUIET = new Set(['hospitals', 'receivedRateBp', 'dealerRateBp']);
export const cellOf = (key: string, row: Row) => cellText(key as Parameters<typeof cellText>[0], row[key]);
const isZero = (row: Row) => row.payout === 0;
const detailName = (row: Row) => `${cellOf('dealerName', row)} ${cellOf('pharmaName', row)} ${COPY.detail}`.trim();

/** 색만으로 구분하지 않게 아이콘과 글자를 함께 쓴다 */
function StatusBadge({ tone, icon: Icon, className, children }: { tone: 'success' | 'warning' | 'quiet'; icon: typeof ClockIcon; className?: string; children: ReactNode }) {
  return (
    <Badge
      className={cn(
        'h-6 gap-1 rounded-sm px-2 text-body-xs whitespace-nowrap [&>svg]:size-4!',
        { success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', quiet: 'bg-transparent font-normal text-muted-foreground' }[tone],
        className,
      )}
    >
      <Icon aria-hidden="true" />
      {children}
    </Badge>
  );
}

export const ConfirmBadge = ({ confirmed, children }: { confirmed: boolean; children: ReactNode }) => (
  <StatusBadge tone={confirmed ? 'success' : 'warning'} icon={confirmed ? CircleCheckIcon : ClockIcon}>
    {children}
  </StatusBadge>
);

/**
 * 눈에 띄어야 하는 미충족만 배지다. 충족은 바탕 없이 아이콘과 글자만 둔다. 둘은 아이콘과 글자로도 구분된다.
 * 폭은 둘 다 「미충족」이 들어가는 만큼(여백·아이콘 2.375rem + 세 글자)이라 카드의 오른쪽 끝에서도 글자가 같은 자리에서 시작한다
 */
const Threshold = ({ met }: { met: boolean }) => (
  <StatusBadge tone={met ? 'quiet' : 'warning'} icon={met ? CheckIcon : TriangleAlertIcon} className="min-w-[calc(2.375rem+2.625em)] justify-start">
    {cellText('thresholdMet', met)}
  </StatusBadge>
);

/** 금액에만 쓴다. 「원」은 숫자보다 작고 가늘게 두고, 읽히는 글자는 그대로다 */
export function Money({ text }: { text: string }) {
  if (!text.endsWith('원')) return text;
  return (
    <>
      {text.slice(0, -1)}
      <span className="ml-px text-[0.8em] font-normal">원</span>
    </>
  );
}

// 칸마다 필요한 너비(px). 남는 폭은 이 비율로 나눠 가져 표가 옆으로 밀리지 않는다.
// 합이 1132 라 폭 1280px 화면부터 여덟 자리 합계도 다 들어간다. 칸을 더하면 globals.css 의 fits-table 경계도 다시 본다
const WIDTH: Record<string, number> = { dealerName: 80, pharmaName: 90, hospitals: 110, prescriptionAmount: 124, thresholdMet: 96, receivedRateBp: 102, received: 124, dealerRateBp: 94, payout: 124, companyMargin: 108 };
const widthOf = (key: string) => WIDTH[key] ?? 100;
const DETAIL_WIDTH = 80;

/**
 * 네 역할이 모두 쓰는 표 하나. 칸과 차례는 API 의 columns 그대로이고, 응답에 없는 칸은 만들지 않는다.
 * 강약은 세 단계다: 강조 칸(역할에게 가장 중요한 금액) → 이름과 금액 → 비율·거래처 같은 참고 값
 */
export function SettlementTable({ columns, rows, totals, focus, showDealer, found, sort, onSort, onDetail, onTotal }: ListProps & { totals: Record<string, number>; sort: Sort[]; onSort: (sort: Sort[]) => void; onTotal: () => void }) {
  const cols = columns.filter((c) => c.key !== 'dealerId' && (showDealer || c.key !== 'dealerName'));
  const sum = cols.reduce((n, c) => n + widthOf(c.key), DETAIL_WIDTH);
  // 합계 이름표는 첫 금액 앞까지의 글자 칸을 이어 쓴다
  const lead = Math.max(1, cols.findIndex((c) => NUMERIC.has(c.key)));
  // 금액 순으로 늘어놓으면 한 딜러의 줄이 흩어진다. 그때는 이름을 묶지 않고 줄마다 적는다
  const grouped = !sort.length || sort[0]?.key === 'dealerName';
  const sameDealer = (a?: Row, b?: Row) => grouped && !!a && !!b && a.dealerId === b.dealerId;
  const align = (key: string) => (NUMERIC.has(key) ? 'text-right tabular-nums' : 'text-left');

  // 목록은 하나로 이어지고, 왼쪽 번호는 그 안의 위치다. 번호를 누르면 그 줄로 가고, 스크롤하면 번호가 따라온다
  const box = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  // 번호 하나가 가리키는 줄 수는 지금 한 번에 보이는 줄 수다. 다 보이면 번호가 필요 없다
  const [size, setSize] = useState(rows.length);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      if (el.scrollHeight <= el.clientHeight + 1) return setSize(rows.length);
      const heightOf = (part: string) => el.querySelector<HTMLElement>(part)?.offsetHeight ?? 0;
      const room = el.clientHeight - heightOf('thead') - heightOf('tfoot');
      setSize(Math.max(1, Math.floor(room / (heightOf('tbody') / rows.length))));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [rows.length]);
  const last = Math.ceil(rows.length / size) - 1;
  const topOf = (at: number) => {
    const lines = box.current?.querySelectorAll<HTMLElement>('tbody tr');
    return (lines?.[at * size]?.offsetTop ?? 0) - (lines?.[0]?.offsetTop ?? 0);
  };
  // 스크롤은 한 번에 수십 번 알려 온다. 줄의 위치를 재는 일은 화면을 한 번 그릴 때 한 번만 한다
  const frame = useRef(0);
  const onScroll = () => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      follow();
    });
  };
  const follow = () => {
    const el = box.current;
    if (!el) return;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    let at = last;
    while (!atEnd && at > 0 && topOf(at) > el.scrollTop + 1) at--;
    setPage(Math.max(0, at));
  };

  return (
    <div className="relative">
      {last > 0 && <Pager page={Math.min(page, last)} size={size} total={rows.length} onPage={(to) => box.current?.scrollTo({ top: topOf(to), behavior: 'smooth' })} />}
      {/* 카드 아래 끝이 화면 아래에 맞는 높이(17rem 은 표 위의 머리줄·제목·도구줄과 아래 여백). 줄이 더 많으면 이 안에서 스크롤한다 */}
      <div ref={box} onScroll={onScroll} className="relative max-h-[max(24rem,calc(100dvh-17rem))] overflow-y-auto overscroll-y-contain rounded-b-xl">
        <table className="w-full table-fixed text-body-sm">
          <TableHeader className="sticky top-0 z-10 shadow-line">
            <TableRow className="bg-muted hover:bg-muted">
              {cols.map((c, i) => {
                const at = sort.findIndex((s) => s.key === c.key);
                const desc = sort[at]?.desc;
                const Arrow = desc ? ArrowDownIcon : ArrowUpIcon;
                return (
                  <TableHead
                    key={c.key}
                    aria-sort={at < 0 ? undefined : desc ? 'descending' : 'ascending'}
                    style={{ width: `${(widthOf(c.key) / sum) * 100}%` }}
                    className={cn('h-10 px-2 text-body-xs font-medium text-muted-foreground', align(c.key), c.key === 'thresholdMet' && 'pl-4', i === 0 && 'pl-6', c.key === focus && 'bg-accent font-bold text-primary')}
                  >
                    <Hint
                      text={HELP[c.key]}
                      onClick={() => {
                        box.current?.scrollTo({ top: 0 });
                        onSort(nextSort(sort, c.key));
                      }}
                      className={cn('h-8 cursor-pointer transition-colors duration-150 hover:text-foreground', at >= 0 && 'font-bold text-foreground', c.key === focus && 'text-primary hover:text-primary')}
                    >
                      {at >= 0 && (
                        <span className="text-primary">
                          <Arrow aria-hidden="true" className="inline size-4" />
                          {/* 여러 칸으로 정렬할 때만 순위를 적는다 */}
                          {sort.length > 1 && <span className="mr-0.5 tabular-nums">{at + 1}</span>}
                        </span>
                      )}
                      {c.label}
                    </Hint>
                  </TableHead>
                );
              })}
              <TableHead className="h-10">
                <span className="sr-only">{COPY.detail}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, i) => {
              const first = !sameDealer(rows[i - 1], row);
              let span = 1;
              while (sameDealer(row, rows[i + span])) span++;
              return (
                <TableRow key={i} className={cn('group h-11 border-t! border-b-0 hover:bg-muted', grouped && first && i > 0 && 'border-t-border-strong')}>
                  {cols.map((c, at) =>
                    c.key === 'dealerName' ? (
                      first && (
                        <th key={c.key} scope="row" rowSpan={span} className="bg-card pr-2 pl-6 text-left align-top leading-11 font-bold">
                          {/* 그 딜러의 줄을 지나는 동안 이름이 머리글 밑에 남는다 */}
                          <div className="sticky top-10">
                            <Clip text={cellOf(c.key, row)} />
                          </div>
                        </th>
                      )
                    ) : (
                      <TableCell
                        key={c.key}
                        className={cn(
                          'px-2 py-0',
                          NUMERIC.has(c.key) ? MONEY : 'truncate',
                          align(c.key),
                          at === 0 && 'pl-6 font-bold',
                          QUIET.has(c.key) && 'text-muted-foreground',
                          c.key === focus && 'bg-accent/50 font-bold',
                          isZero(row) && NUMERIC.has(c.key) && 'font-normal text-muted-foreground',
                        )}
                      >
                        {c.key === 'thresholdMet' ? (
                          <Threshold met={row.thresholdMet === true} />
                        ) : NUMERIC.has(c.key) ? (
                          <Money text={cellOf(c.key, row)} />
                        ) : (
                          <Clip text={cellOf(c.key, row)} />
                        )}
                      </TableCell>
                    ),
                  )}
                  <TableCell className="py-0 pr-3 pl-0 text-right">
                    <button
                      type="button"
                      aria-label={detailName(row)}
                      onClick={() => onDetail(i)}
                      className={detailButton}
                    >
                      {COPY.detail}
                    </button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
          <TableFooter className="sticky bottom-0 z-10 border-t-0 bg-muted shadow-line">
            <TableRow className="group h-11 hover:bg-transparent">
              {cols
                .filter((_, i) => i === 0 || i >= lead)
                .map((c, i) => (
                  <TableCell
                    key={c.key}
                    colSpan={i === 0 ? lead : 1}
                    className={cn('px-2 py-0 font-bold', i === 0 ? 'truncate' : MONEY, align(c.key), i === 0 && 'pl-6', c.key === focus && 'bg-accent text-primary')}
                  >
                    {i === 0 ? (
                      COPY.total(rows.length, found)
                    ) : totals[c.key] === undefined ? (
                      ''
                    ) : (
                      <span className="double-rule">
                        <Money text={won(totals[c.key] ?? 0)} />
                      </span>
                    )}
                  </TableCell>
                ))}
              <TableCell className="py-0 pr-3 pl-0 text-right">
                <button type="button" aria-label={`${COPY.total(rows.length, found)} ${COPY.detail}`} onClick={onTotal} className={detailButton}>
                  {COPY.detail}
                </button>
              </TableCell>
            </TableRow>
          </TableFooter>
        </table>
      </div>
    </div>
  );
}

/**
 * 표가 다 들어가지 않는 폭에서 쓰는 카드. 이름·거래처·가장 중요한 금액만 두고, 나머지는 카드를 누르면 여는 상세에 있다.
 * 다른 칸으로 정렬하면 그 값도 한 줄 보인다. 안 보이는 값으로 늘어선 목록은 차례를 알 수 없다
 */
export function SettlementCards({ columns, rows, focus, showDealer, sort, onDetail }: ListProps & { sort: Sort[] }) {
  const main = columns.find((c) => c.key === focus);
  const extra = columns.filter((c) => sort.some((s) => s.key === c.key) && c.key !== focus && NUMERIC.has(c.key));
  return (
    <ul className="divide-y border-t">
      {rows.map((row, i) => (
        <li key={i}>
          <button type="button" onClick={() => onDetail(i)} className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors duration-150 -outline-offset-2! hover:bg-muted active:bg-accent">
            <span className="flex w-full items-center justify-between gap-2">
              <span className="min-w-0 truncate text-body-md font-bold">
                {showDealer && `${cellOf('dealerName', row)} · `}
                {cellOf('pharmaName', row)}
              </span>
              {'thresholdMet' in row && <Threshold met={row.thresholdMet === true} />}
            </span>
            {'hospitals' in row && <span className="w-full truncate text-muted-foreground">{cellOf('hospitals', row)}</span>}
            {extra.map((c) => (
              <span key={c.key} className="flex w-full justify-between gap-4 pr-5 tabular-nums">
                <span className="text-muted-foreground">{c.label}</span>
                {cellOf(c.key, row)}
              </span>
            ))}
            {main && (
              <span className="flex w-full items-center justify-between gap-4">
                <span className="text-muted-foreground">{main.label}</span>
                <span className={cn('flex items-center gap-1 text-heading-sm font-bold tabular-nums', isZero(row) && 'font-normal text-muted-foreground')}>
                  <span>
                    <Money text={cellOf(main.key, row)} />
                  </span>
                  <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                </span>
              </span>
            )}
            <span className="sr-only">{COPY.detail}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
