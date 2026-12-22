'use client';

import { useRef, type ReactNode } from 'react';
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { ColumnHandles, fitWidth, type HandleColumn } from '@/components/common/column-handles';
import { Money } from '@/components/common/money';
import { COPY, HELP } from '@/components/copy';
import { alignOf, cellOf, isZero, NUMERIC, shownColumns, Threshold, type ListProps } from '@/components/settlement/cells';
import { Clip, Hint } from '@/components/settlement/hint';
import { ListPager } from '@/components/settlement/pager';
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Cell, Row } from '@/lib/settlement-api';
import { nextSort, type Sort } from '@/lib/sort';
import { cn } from '@/lib/utils';
import { won } from '@/views/format';

const detailButton = 'inline-flex h-control-sm items-center rounded-md px-2 text-body-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 group-hover:text-primary hover:bg-accent';

/** 글자의 오른쪽 끝이 도구줄의 마지막 단추와 맞는다(카드 안쪽 여백 1.5rem 에서 단추의 안쪽 여백을 뺀 만큼). 스크롤바가 자리를 먹으면 그만큼 덜 띄운다 */
const DETAIL = 'py-0 pr-[calc(1rem-var(--scrollbar,0px))] pl-0 text-right';

/** 경계 양쪽의 여백은 모든 칸이 같다. 첫 칸의 왼쪽만 카드의 안쪽 여백과 맞춘다 */
const PAD = 'px-(--cell-pad,1rem)';
/** 참고로만 보는 칸 */
const QUIET = new Set(['hospitals', 'receivedRateBp', 'dealerRateBp']);
const detailName = (row: Row) => `${cellOf('dealerName', row)} ${cellOf('pharmaName', row)} ${COPY.detail}`.trim();

/** 충족의 폭도 「미충족」이 들어가는 만큼(여백·아이콘 2.375rem + 세 글자)이라 가운데에 두어도 아이콘과 글자가 위아래로 한 줄에 선다 */
const SAME_WIDTH = 'min-w-[calc(2.375rem+2.625em)] justify-start';

/**
 * 칸마다 내용에 필요한 너비(rem). 여백은 모든 칸이 같고, 남는 폭도 똑같이 나눠 칸 사이가 고르다.
 * 대표의 모든 칸을 더해도 폭 1280px 화면부터 여덟 자리 합계가 다 들어간다. 칸을 더하면 globals.css 의 fits-table 경계도 다시 본다
 */
const WIDTH: Record<string, number> = { dealerName: 3, pharmaName: 4.25, hospitals: 6, thresholdMet: 4.5 };
const NUMBER_WIDTH = 6.25;

function widthsOf(cols: Cell[], rows: Row[], totals: Record<string, number>, focus: string): HandleColumn[] {
  const columns = cols.map(({ key, label }): HandleColumn => {
    if (!NUMERIC.has(key)) return { key, label, width: WIDTH[key] ?? 4, min: key === 'thresholdMet' ? 4.5 : 2.5, grow: 1 };
    // 숫자의 폭이 모두 같아 가장 긴 글자가 가장 넓다
    const total = totals[key] === undefined ? '' : won(totals[key]);
    const longest = rows.map((row) => cellOf(key, row)).reduce((max, text) => (text.length > max.length ? text : max), total);
    const fit = <span className={cn((total || key === focus) && 'font-bold')}><Money text={longest} /></span>;
    return { key, label, width: NUMBER_WIDTH, min: 3, grow: 1, fit };
  });
  // 남는 폭을 주지 않아야 글자의 끝이 도구줄의 마지막 단추와 맞는다
  return [...columns, { key: 'detail', label: COPY.detail, width: 3, min: 3, grow: 0 }];
}

/** 숫자는 칸 가운데에 둔 덩어리 안에서 오른쪽에 맞춘다. 가운데에 서면서도 자릿수와 「원」이 위아래로 맞는다 */
const NumberBlock = ({ of, children }: { of: string; children: ReactNode }) => (
  <span style={{ width: fitWidth(of) }} className="inline-block text-right whitespace-nowrap">
    {children}
  </span>
);

/**
 * 네 역할이 모두 쓰는 표 하나. 칸과 차례는 API 의 columns 그대로이고, 응답에 없는 칸은 만들지 않는다.
 * 강약은 세 단계다: 강조 칸(역할에게 가장 중요한 금액) → 이름과 금액 → 비율·거래처 같은 참고 값
 */
export function SettlementTable({ columns, rows, totals, focus, showDealer, found, widthKey, sort, onSort, onDetail, onTotal }: ListProps & { widthKey: string; totals: Record<string, number>; sort: Sort[]; onSort: (sort: Sort[]) => void; onTotal: () => void }) {
  const cols = shownColumns(columns, showDealer);
  // 합계 이름표는 첫 금액 앞까지의 글자 칸을 이어 쓴다
  const lead = Math.max(1, cols.findIndex((c) => NUMERIC.has(c.key)));
  // 금액 순으로 늘어놓으면 한 딜러의 줄이 흩어진다. 그때는 이름을 묶지 않고 줄마다 적는다
  const grouped = !sort.length || sort[0]?.key === 'dealerName';
  const sameDealer = (a?: Row, b?: Row) => grouped && !!a && !!b && a.dealerId === b.dealerId;

  const box = useRef<HTMLDivElement>(null);
  const widths = widthsOf(cols, rows, totals, focus);

  return (
    <div className="relative">
      <ListPager box={box} count={rows.length} />
      <ColumnHandles storageKey={widthKey} columns={widths} />
      {/* 카드 아래 끝이 화면 아래에 맞는 높이(17rem 은 표 위의 머리줄·제목·도구줄과 아래 여백). 줄이 더 많으면 이 안에서 스크롤한다 */}
      <div ref={box} className="relative max-h-[max(24rem,calc(100dvh-17rem))] overflow-y-auto overscroll-y-contain rounded-b-xl">
        <table className="w-full table-fixed text-body-sm">
          {/* 너비는 ColumnHandles 가 적는다 */}
          <colgroup>
            {widths.map((c) => (
              <col key={c.key} />
            ))}
          </colgroup>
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
                    className={cn('h-10 text-body-xs font-medium text-muted-foreground', PAD, alignOf(c.key), i === 0 && 'pl-6', c.key === focus && 'bg-accent font-bold text-primary')}
                  >
                    {/* 화살표는 칸 이름의 자리를 밀지 않게 왼쪽 여백에 띄운다 */}
                    <div className="relative inline-block max-w-full align-middle">
                      {at >= 0 && (
                        <span className="pointer-events-none absolute top-1/2 right-full -translate-y-1/2 whitespace-nowrap text-primary">
                          <Arrow aria-hidden="true" className="inline size-4" />
                          {/* 여러 칸으로 정렬할 때만 순위를 적는다 */}
                          {sort.length > 1 && <span className="mr-0.5 tabular-nums">{at + 1}</span>}
                        </span>
                      )}
                      <Hint
                        text={HELP[c.key]}
                        onClick={() => {
                          box.current?.scrollTo({ top: 0 });
                          onSort(nextSort(sort, c.key));
                        }}
                        className={cn('h-8 cursor-pointer transition-colors duration-150 hover:text-foreground', at >= 0 && 'font-bold text-foreground', c.key === focus && 'text-primary hover:text-primary')}
                      >
                        {c.label}
                      </Hint>
                    </div>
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
              // 이름은 묶음의 첫 줄에만 있어 거기서만 센다
              let span = 1;
              if (first) while (sameDealer(row, rows[i + span])) span++;
              return (
                <TableRow key={i} className={cn('group h-11 border-t! border-b-0 hover:bg-muted', grouped && first && i > 0 && 'border-t-border-strong')}>
                  {cols.map((c, at) =>
                    c.key === 'dealerName' ? (
                      first && (
                        <th key={c.key} scope="row" rowSpan={span} className={cn('bg-card align-top font-bold', PAD, alignOf(c.key), 'pl-6')}>
                          {/* 그 딜러의 줄을 지나는 동안 이름이 머리글 밑에 남는다. 위 여백은 같은 줄의 다른 글자와 높이를 맞춘 값이다(줄 높이에서 글자 한 줄과 선을 뺀 절반) */}
                          <div className="sticky top-10 pt-[calc((2.75rem-1.5em-1px)/2)]">
                            <Clip text={cellOf(c.key, row)} />
                          </div>
                        </th>
                      )
                    ) : (
                      <TableCell
                        key={c.key}
                        className={cn(
                          'py-0',
                          PAD,
                          alignOf(c.key),
                          NUMERIC.has(c.key) ? 'tabular-nums' : 'truncate',
                          at === 0 && 'pl-6 font-bold',
                          QUIET.has(c.key) && 'text-muted-foreground',
                          c.key === focus && 'bg-accent/50 font-bold',
                          isZero(row) && NUMERIC.has(c.key) && 'font-normal text-muted-foreground',
                        )}
                      >
                        {c.key === 'thresholdMet' ? (
                          <div className="flex justify-center">
                            <Threshold met={row.thresholdMet === true} className={SAME_WIDTH} />
                          </div>
                        ) : NUMERIC.has(c.key) ? (
                          <NumberBlock of={c.key}>
                            <Money text={cellOf(c.key, row)} />
                          </NumberBlock>
                        ) : (
                          <Clip text={cellOf(c.key, row)} />
                        )}
                      </TableCell>
                    ),
                  )}
                  <TableCell className={DETAIL}>
                    <button
                      type="button"
                      aria-label={detailName(row)}
                      onClick={() => onDetail(row)}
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
                    className={cn('py-0 font-bold', PAD, i === 0 ? 'truncate pl-6 text-left' : cn('tabular-nums', alignOf(c.key)), c.key === focus && 'bg-accent text-primary')}
                  >
                    {i === 0 ? (
                      COPY.total(rows.length, found)
                    ) : totals[c.key] === undefined ? (
                      ''
                    ) : (
                      <NumberBlock of={c.key}>
                        <span className="double-rule">
                          <Money text={won(totals[c.key] ?? 0)} />
                        </span>
                      </NumberBlock>
                    )}
                  </TableCell>
                ))}
              <TableCell className={DETAIL}>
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
