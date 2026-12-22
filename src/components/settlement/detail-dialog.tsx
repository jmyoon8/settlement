'use client';

import type { ReactNode } from 'react';
import { Money } from '@/components/common/money';
import { COPY } from '@/components/copy';
import { cellOf } from '@/components/settlement/cells';
import { CloseButton } from '@/components/settlement/close-button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { Role } from '@/lib/routes';
import type { Row, Settlement, Step } from '@/lib/settlement-api';
import { cn } from '@/lib/utils';
import { monthText, won } from '@/views/format';

type Props = {
  role: Role;
  data: Settlement | undefined;
  /** 'total' 이면 합계, 줄이면 그 정산, 없으면 닫힌 창이다 */
  detail: Row | 'total' | undefined;
  /** 합계가 누구의 것인지 */
  dealer: string;
  found: boolean;
  onClose: () => void;
};

/** 정산 하나 또는 합계의 상세 창 */
export function DetailDialog({ role, data, detail, dealer, found, onClose }: Props) {
  return (
    <Dialog open={!!data && !!detail} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-role={role}
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-4 overflow-y-auto p-6 text-body-sm shadow-pop sm:max-w-md"
      >
        {data && detail && (detail === 'total' ? <TotalDetail data={data} dealer={dealer} found={found} /> : <RowDetail data={data} row={detail} />)}
      </DialogContent>
    </Dialog>
  );
}

function DetailHead({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <DialogTitle className="text-heading-sm font-bold">{title}</DialogTitle>
        <DialogDescription className="text-body-sm">{desc}</DialogDescription>
      </div>
      <CloseButton className="-mt-2 -mr-2" />
    </div>
  );
}

/** 정산 하나의 상세: 표의 값을 먼저, 계산 근거를 아래에 둔다 */
function RowDetail({ data, row }: { data: Settlement; row: Row }) {
  const inReceipt = new Set(row.steps.flatMap((s) => [s.label, ...s.terms.map((t) => t.label)]));
  return (
    <>
      <DetailHead title={cellOf('pharmaName', row)} desc={`${cellOf('dealerName', row)} · ${monthText(data.month)}`} />
      <dl className="divide-y border-y empty:hidden">
        {data.columns
          // 아래 계산 근거에 나오는 값은 위에서 되풀이하지 않는다
          .filter((c) => !['dealerId', 'dealerName', 'pharmaName'].includes(c.key) && !inReceipt.has(c.label))
          .map((c) => (
            <div key={c.key} className="flex items-center justify-between gap-4 py-2">
              <dt className="shrink-0 text-muted-foreground">{c.label}</dt>
              <dd className={cn('text-right font-medium tabular-nums', c.key === data.focus && 'text-heading-sm font-bold text-primary')}>
                {cellOf(c.key, row)}
              </dd>
            </div>
          ))}
      </dl>
      <Basis id="basis" title={COPY.basis}>
        {row.steps.length === 0 ? <p>{row.basis}</p> : <Receipt steps={row.steps} />}
      </Basis>
    </>
  );
}

/** 합계 상세: 합계가 나온 식을 먼저, 그 금액을 이루는 딜러별·제약사별 금액을 아래에 둔다 */
function TotalDetail({ data, dealer, found }: { data: Settlement; dealer: string; found: boolean }) {
  return (
    <>
      <DetailHead title={COPY.total(data.rows.length, found)} desc={`${dealer} · ${monthText(data.month)}`} />
      <Basis id="total-basis" title={COPY.totalBasis}>
        <Receipt steps={data.total.steps} note={COPY.totalRounding} />
      </Basis>
      {data.total.panels.map((p) => (
        <section key={p.title} aria-label={p.title}>
          <h3 className="flex justify-between gap-4 border-b border-border-strong pb-2 font-bold">
            {p.title}
            <span className="tabular-nums">
              <Money text={won(p.total)} />
            </span>
          </h3>
          <ul className="divide-y">
            {p.bars.map((b, i) => (
              <li key={i} className={cn('flex justify-between gap-4 py-2', b.amount === 0 && 'text-muted-foreground')}>
                {b.label}
                <span className="tabular-nums">
                  <Money text={won(b.amount)} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const Basis = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="flex flex-col gap-3 rounded-lg bg-muted p-4">
    <h3 id={id} className="font-bold">
      {title}
    </h3>
    {children}
  </section>
);

/** 계산 근거를 영수증처럼: 단계마다 왼쪽에 이름과 식, 오른쪽에 결과. 마지막 단계가 답이라 장부의 합계처럼 위에 한 줄, 아래에 두 줄을 긋는다 */
function Receipt({ steps, note = COPY.rounding }: { steps: Step[]; note?: string }) {
  return (
    <>
      <ol className="flex flex-col gap-3">
        {steps.map(({ label, result, op, terms }, i) => {
          const answer = i === steps.length - 1;
          return (
            <li key={label} className={cn('flex flex-col', answer && i > 0 && 'border-t border-border-strong pt-3')}>
              <p className={cn('flex items-baseline justify-between gap-4 whitespace-nowrap', answer ? 'font-bold' : 'font-medium')}>
                {label}
                <span className={cn('tabular-nums', answer && 'double-rule text-heading-sm text-primary')}>
                  <Money text={result} />
                </span>
              </p>
              {terms.length > 0 && (
                <p className={cn('flex flex-wrap gap-x-1 text-body-xs text-muted-foreground tabular-nums', answer && 'mt-2')}>
                  {terms.map((t, at) => (
                    <span key={t.label} className="whitespace-nowrap">
                      {at > 0 && `${op} `}
                      {t.label} {t.text}
                    </span>
                  ))}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-body-xs text-muted-foreground">{note}</p>
    </>
  );
}
