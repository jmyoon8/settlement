'use client';

import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react';
import { Money } from '@/components/common/money';
import { COPY, HELP } from '@/components/copy';
import { cellOf, isZero, NUMERIC, shownColumns, Threshold, type ListProps } from '@/components/settlement/cells';
import { Clip, Hint } from '@/components/settlement/hint';
import { Pager } from '@/components/settlement/pager';
import { usePages } from '@/components/settlement/use-pages';
import { TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Row } from '@/lib/settlement-api';
import { nextSort, type Sort } from '@/lib/sort';
import { cn } from '@/lib/utils';
import { won } from '@/views/format';

const detailButton = 'inline-flex h-control-sm items-center rounded-md px-2 text-body-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 group-hover:text-primary hover:bg-accent';

/** 금액은 「…」로 줄이지 않는다. 숫자가 잘리면 다른 금액으로 읽힌다. 자리가 모자라면 줄을 바꾼다 */
const MONEY = 'whitespace-normal wrap-anywhere';
/** 참고로만 보는 칸 */
const QUIET = new Set(['hospitals', 'receivedRateBp', 'dealerRateBp']);
const detailName = (row: Row) => `${cellOf('dealerName', row)} ${cellOf('pharmaName', row)} ${COPY.detail}`.trim();

/** 지급 기준의 폭은 충족도 「미충족」이 들어가는 만큼(여백·아이콘 2.375rem + 세 글자)이라 글자가 한 줄로 선다 */
const SAME_START = 'min-w-[calc(2.375rem+2.625em)] justify-start';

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
  const cols = shownColumns(columns, showDealer);
  const sum = cols.reduce((n, c) => n + widthOf(c.key), DETAIL_WIDTH);
  // 합계 이름표는 첫 금액 앞까지의 글자 칸을 이어 쓴다
  const lead = Math.max(1, cols.findIndex((c) => NUMERIC.has(c.key)));
  // 금액 순으로 늘어놓으면 한 딜러의 줄이 흩어진다. 그때는 이름을 묶지 않고 줄마다 적는다
  const grouped = !sort.length || sort[0]?.key === 'dealerName';
  const sameDealer = (a?: Row, b?: Row) => grouped && !!a && !!b && a.dealerId === b.dealerId;
  const align = (key: string) => (NUMERIC.has(key) ? 'text-right tabular-nums' : 'text-left');

  const { box, page, size, last, onScroll, goTo } = usePages(rows.length);

  return (
    <div className="relative">
      {last > 0 && <Pager page={page} size={size} total={rows.length} onPage={goTo} />}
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
              // 이름은 묶음의 첫 줄에만 있어 거기서만 센다
              let span = 1;
              if (first) while (sameDealer(row, rows[i + span])) span++;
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
                          <Threshold met={row.thresholdMet === true} className={SAME_START} />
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
