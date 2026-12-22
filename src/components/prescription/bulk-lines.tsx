import { Fragment, memo } from 'react';
import { TriangleAlertIcon } from 'lucide-react';
import { Clip } from '@/components/common/hint';
import { Money } from '@/components/common/money';
import { BULK, ENTRY } from '@/components/prescription/copy';
import { SAME_WIDTH, Verified } from '@/components/prescription/entry-list';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** 붙여 넣은 표의 한 줄. 틀린 줄의 cells 는 붙여 넣은 글자 그대로이고, 맞는 줄은 저장할 모양이다. at 은 틀린 칸이 몇째인지다 */
export type Line = { row: number; cells: string[]; verified?: boolean; wrong?: { at: number | undefined; message: string } };

/** 한 번에 그리는 줄 수. 넘는 것은 건수로만 알린다 */
const SHOWN = 500;

const COLUMNS = [
  { label: BULK.row, className: 'w-14' },
  { label: ENTRY.dealer, className: 'w-24' },
  { label: ENTRY.pharma, className: 'w-32' },
  { label: ENTRY.hospital, className: '' },
  { label: ENTRY.amount, className: 'w-44' },
  { label: ENTRY.verified, className: 'w-32' },
];

const Reason = ({ row, message }: { row: number; message: string }) => (
  <p className="flex gap-1 text-destructive">
    <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
    <span className="min-w-0 wrap-anywhere">{BULK.reason(row, message)}</span>
  </p>
);

/** 붙여 넣은 줄의 묶음. 넓으면 표, 좁으면 카드다 */
export const LineList = memo(function LineList({ title, desc, lines }: { title: string; desc?: string; lines: Line[] }) {
  const shown = lines.slice(0, SHOWN);
  // 숫자의 폭이 모두 같아 가장 긴 글자가 가장 넓다
  const longest = shown.reduce((max, { cells: [, , , text = ''] }) => (text.length > max.length ? text : max), '');
  const bad = (line: Line, at: number) => line.wrong?.at === at && 'font-bold text-destructive';
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-bold">{title}</h3>
      {desc && <p className="text-muted-foreground">{desc}</p>}
      <div className="overflow-hidden rounded-lg border max-md:hidden">
        <table aria-label={title} className="w-full table-fixed text-body-sm">
          <TableHeader>
            <TableRow className="bg-muted hover:bg-muted">
              {COLUMNS.map((c) => (
                <TableHead key={c.label} className={cn('h-10 px-3 text-center text-body-xs font-medium text-muted-foreground', c.className)}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((line) => {
              const [dealer = '', pharma = '', hospital = '', amount = '', verified = ''] = line.cells;
              return (
                <Fragment key={line.row}>
                  <TableRow className="h-10 border-t! border-b-0 hover:bg-transparent">
                    <TableCell className="px-3 py-0 text-center text-muted-foreground tabular-nums">{line.row}</TableCell>
                    <TableCell className={cn('px-3 py-0 text-center', bad(line, 0))}>
                      <Clip text={dealer} />
                    </TableCell>
                    <TableCell className={cn('px-3 py-0 text-center', bad(line, 1))}>
                      <Clip text={pharma} />
                    </TableCell>
                    <TableCell className={cn('px-3 py-0', bad(line, 2))}>
                      <Clip text={hospital} />
                    </TableCell>
                    <TableCell className={cn('px-3 py-0 text-center font-medium tabular-nums', bad(line, 3))}>
                      {line.wrong ? (
                        // 금액은 틀린 글자여도 줄이지 않는다
                        <span className="wrap-anywhere whitespace-normal">{amount}</span>
                      ) : (
                        // 가장 긴 금액만큼의 덩어리를 칸 가운데에 둔다. 폭은 보이지도 읽히지도 않는 글자가 잡는다
                        <span data-fit={longest} className="inline-block text-right before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-fit)/'']">
                          <Money text={amount} />
                        </span>
                      )}
                    </TableCell>
                    <TableCell className={cn('px-3 py-0 text-center', bad(line, 4))}>
                      {line.verified === undefined ? (
                        <Clip text={verified} />
                      ) : (
                        <div className="flex justify-center">
                          <Verified on={line.verified} className={SAME_WIDTH} />
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                  {line.wrong && (
                    <TableRow className="border-0 hover:bg-transparent">
                      <TableCell colSpan={COLUMNS.length} className="px-3 pt-0 pb-3 whitespace-normal">
                        <Reason row={line.row} message={line.wrong.message} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </table>
      </div>
      <ul aria-label={title} className="divide-y rounded-lg border md:hidden">
        {shown.map((line) => {
          const [dealer, pharma, hospital, amount = '', verified] = line.cells;
          return (
            <li key={line.row} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 wrap-anywhere">
                  <span className="mr-2 text-muted-foreground tabular-nums">{line.row}</span>
                  <b>{[dealer, pharma].filter(Boolean).join(' · ')}</b>
                </span>
                {line.verified === undefined ? <span className="shrink-0 text-muted-foreground">{verified}</span> : <Verified on={line.verified} className={line.verified ? 'pr-0' : ''} />}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-2">
                <span className="min-w-0 wrap-anywhere text-muted-foreground">{hospital}</span>
                <span className="ml-auto text-body-md font-bold wrap-anywhere tabular-nums">{line.wrong ? amount : <Money text={amount} />}</span>
              </div>
              {line.wrong && <Reason row={line.row} message={line.wrong.message} />}
            </li>
          );
        })}
      </ul>
      {lines.length > SHOWN && <p className="text-muted-foreground">{BULK.hidden(lines.length - SHOWN)}</p>}
    </section>
  );
});
