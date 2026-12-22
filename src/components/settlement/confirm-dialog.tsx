'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { AlertDialog } from '@base-ui/react/alert-dialog';
import { TriangleAlertIcon } from 'lucide-react';
import { Money } from '@/components/common/money';
import { COPY } from '@/components/copy';
import type { Stage, useConfirm } from '@/components/settlement/use-confirm';
import { primaryButton, secondaryButton } from '@/components/styles';
import { DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { Role } from '@/lib/routes';
import type { Settlement } from '@/lib/settlement-api';
import { cn } from '@/lib/utils';
import { monthText, won } from '@/views/format';

type Props = {
  role: Role;
  month: string;
  /** 목록에 조건이 걸려 있다. 그래도 그 달 전체를 확정한다고 알린다 */
  found: boolean;
  flow: ReturnType<typeof useConfirm>;
  /** 닫으면 초점이 돌아갈 단추. 확정하고 나면 이 단추가 없어지므로 제목 안의 상태 배지로 간다 */
  opener: RefObject<HTMLElement | null>;
  heading: RefObject<HTMLElement | null>;
};

/** 한 달 확정의 확인 창. 되돌릴 수 없는 일이라 바깥을 눌러서는 닫히지 않고, 처음 초점은 취소다 */
export function ConfirmDialog({ role, month, found, flow, opener, heading }: Props) {
  const { open, stage, close, confirm, retry, check } = flow;
  const cancel = useRef<HTMLButtonElement>(null);
  const busy = stage.kind === 'busy';
  const over = stage.kind === 'over';

  // 확정을 누른 뒤 내용이 바뀌면(자료가 바뀜, 끝남) 초점을 취소·닫기로 옮긴다. 같은 자리의 확정 단추가 이어서 눌리지 않는다
  useEffect(() => {
    if (!busy) cancel.current?.focus();
  }, [stage.kind, busy]);

  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        data-role={role}
        showCloseButton={false}
        initialFocus={cancel}
        finalFocus={() => (over ? heading.current : opener.current) ?? true}
        aria-busy={busy || stage.kind === 'loading'}
        className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 text-body-sm shadow-pop sm:max-w-md"
      >
        <p role="status" className="sr-only">
          {busy ? COPY.confirm.busy : stage.kind === 'loading' ? COPY.loading : ''}
        </p>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-6">
          <div>
            <DialogTitle className="text-heading-sm font-bold">{over ? stage.title : COPY.confirm.title(monthText(month))}</DialogTitle>
            {!over && <DialogDescription className="text-body-sm">{found ? COPY.confirm.whole : COPY.confirm.desc}</DialogDescription>}
          </div>
          <Body stage={stage} month={month} onCheck={check} />
        </div>
        <div className="flex gap-2 border-t p-4">
          <DialogClose ref={cancel} disabled={busy} className={cn(secondaryButton, 'flex-1 px-0 disabled:opacity-50')}>
            {over || (stage.kind === 'failed' && stage.after === 'lost') ? COPY.confirm.close : COPY.confirm.cancel}
          </DialogClose>
          {stage.kind === 'failed' ? (
            <button key="retry" type="button" onClick={retry} className={cn(primaryButton, 'h-control flex-1')}>
              {stage.after === 'lost' ? COPY.confirm.recheck : COPY.retry}
            </button>
          ) : (
            !over && (
              <button
                key="confirm"
                type="button"
                onClick={confirm}
                disabled={stage.kind === 'loading' || (stage.kind === 'ready' && !!stage.data.unverifiedCount && !stage.checked)}
                // 보내는 동안에는 누를 수 없지만 초점은 그대로 둔다. disabled 로 바꾸면 초점이 사라진다
                aria-disabled={busy}
                className={cn(primaryButton, 'h-control flex-1 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50')}
              >
                {busy ? COPY.confirm.busy : COPY.confirm.button}
              </button>
            )
          )}
        </div>
      </DialogContent>
    </AlertDialog.Root>
  );
}

function Body({ stage, month, onCheck }: { stage: Stage; month: string; onCheck: (checked: boolean) => void }) {
  if (stage.kind === 'loading')
    return (
      <div aria-hidden="true" className="flex flex-col gap-4">
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  if (stage.kind === 'over') return <p role="alert">{stage.desc}</p>;
  if (stage.kind === 'failed')
    return (
      <p role="alert" className="font-medium text-destructive">
        {stage.message}
      </p>
    );
  const { data, note, checked } = stage;
  return (
    <>
      {note && (
        <p role="alert" className="font-medium text-destructive">
          {note}
        </p>
      )}
      <Totals data={data} />
      <p>
        <strong className="font-bold">{COPY.confirm.forever}</strong> {COPY.confirm.locked(monthText(month))}
      </p>
      {!!data.unverifiedCount && (
        <div className="flex flex-col gap-2 rounded-lg bg-warning-soft p-4 pb-2">
          <p className="flex items-center gap-1 font-bold text-warning">
            <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
            {COPY.confirm.unverified(data.unverifiedCount)}
          </p>
          <p>{COPY.confirm.left}</p>
          <label className="flex min-h-control cursor-pointer items-center gap-2 font-medium">
            <input type="checkbox" checked={checked} disabled={stage.kind === 'busy'} onChange={(e) => onCheck(e.target.checked)} className="size-5 shrink-0 cursor-pointer accent-primary" />
            {COPY.confirm.agree(data.unverifiedCount)}
          </label>
        </div>
      )}
    </>
  );
}

/** 확정할 건수와 합계. 이름과 금액은 API 가 준 것이다 */
const Totals = ({ data }: { data: Settlement }) => (
  <dl className="flex flex-col gap-1 rounded-lg bg-muted p-4">
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{COPY.confirm.count}</dt>
      <dd className="font-medium tabular-nums">{COPY.count(data.rows.length)}</dd>
    </div>
    {data.columns
      .filter((c) => ['received', 'payout', 'companyMargin'].includes(c.key))
      .map((c) => (
        <div key={c.key} className="flex items-baseline justify-between gap-4 whitespace-nowrap">
          <dt className="text-muted-foreground">{c.label}</dt>
          <dd className={cn('tabular-nums', c.key === data.focus ? 'text-heading-sm font-bold text-primary' : 'font-medium')}>
            <Money text={won(data.totals[c.key] ?? 0)} />
          </dd>
        </div>
      ))}
  </dl>
);
