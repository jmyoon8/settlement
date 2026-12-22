'use client';

import { useState, type ReactNode } from 'react';
import { CheckIcon, SlidersHorizontalIcon, XIcon } from 'lucide-react';
import { COPY } from '@/components/copy';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { View } from '@/lib/routes';
import type { Cell, Settlement } from '@/lib/settlement-api';
import { NO_FILTER, type Filter, type List } from '@/lib/list-query';
import { nextSort, type Sort } from '@/lib/sort';
import { cn } from '@/lib/utils';
import { cellText } from '@/views/format';

type Props = { view: View; filter: Filter; sort: Sort[]; onApply: (next: Pick<List, 'filter' | 'sort'>) => void; options: Settlement['options']; columns: Cell[]; cols: string };

/** 필터 버튼과 창. 창에서 고르는 동안에는 목록이 그대로이고 「적용」을 눌러야 바뀐다 */
export function FilterDialog(props: Props) {
  const [open, setOpen] = useState(false);
  const count = props.filter.dealers.length + props.filter.pharmas.length + (props.filter.met ? 1 : 0);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={count ? `${COPY.filter.title}, ${count}개 적용 중` : COPY.filter.title}
        className={cn('flex h-control-sm shrink-0 items-center gap-1 rounded-md border border-input px-3 text-body-xs font-medium whitespace-nowrap transition-colors duration-150 hover:bg-accent', count > 0 && 'border-primary bg-accent text-primary')}
      >
        <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
        {COPY.filter.title}
        {count > 0 && <span className="font-bold tabular-nums">{count}</span>}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-role={props.view.role} data-cols={props.cols} showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 text-body-sm shadow-pop sm:max-w-md">
          <FilterForm {...props} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** 창을 열 때마다 새로 만들어진다. 적용하지 않고 닫으면 고르던 것은 사라진다 */
function FilterForm({ view, filter, sort, onApply, options, columns, onDone }: Props & { onDone: () => void }) {
  const [draft, setDraft] = useState(filter);
  const [order, setOrder] = useState(sort);
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const sortable = columns.filter((c) => !['dealerId', 'hospitals', 'thresholdMet'].includes(c.key) && (view.role !== 'dealer' || c.key !== 'dealerName'));

  function apply() {
    onApply({ filter: draft, sort: order });
    onDone();
  }

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <div className="flex items-center justify-between gap-4 p-4 pb-2 pl-6">
        <DialogTitle className="text-heading-sm font-bold">{COPY.filter.title}</DialogTitle>
        <DialogClose aria-label="닫기" className="flex size-control shrink-0 items-center justify-center rounded-md transition-colors duration-150 hover:bg-accent">
          <XIcon aria-hidden="true" className="size-5" />
        </DialogClose>
      </div>
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pt-1 pb-6">
        {/* 볼 수 없는 칸의 조건은 만들지 않는다. 딜러 본인에게는 고를 딜러가 없다 */}
        {view.role !== 'dealer' && (
          <Group title={COPY.filter.dealer}>
            {options.dealers.map((d) => (
              <Chip key={d.id} checked={draft.dealers.includes(d.id)} onChange={() => setDraft((f) => ({ ...f, dealers: toggle(f.dealers, d.id) }))}>
                {d.name}
              </Chip>
            ))}
          </Group>
        )}
        <Group title={COPY.filter.pharma}>
          {options.pharmas.map((name) => (
            <Chip key={name} checked={draft.pharmas.includes(name)} onChange={() => setDraft((f) => ({ ...f, pharmas: toggle(f.pharmas, name) }))}>
              {name}
            </Chip>
          ))}
        </Group>
        {columns.some((c) => c.key === 'thresholdMet') && (
          <Group title={COPY.filter.met}>
            {(['yes', 'no'] as const).map((met) => (
              <Chip key={met} checked={draft.met === met} onChange={() => setDraft((f) => ({ ...f, met: f.met === met ? '' : met }))}>
                {cellText('thresholdMet', met === 'yes')}
              </Chip>
            ))}
          </Group>
        )}
        {/* 표에서는 칸 이름을 눌러 정렬한다. 카드에는 칸 이름이 없어서 여기서 같은 방법으로 고른다 */}
        <Group title={COPY.sort.label} note={COPY.sort.note} className="fits-table:hidden">
          {sortable.map((c) => {
            const at = order.findIndex((s) => s.key === c.key);
            const label = at < 0 ? c.label : c.key.endsWith('Name') ? (order[at]?.desc ? COPY.sort.nameDesc(c.label) : COPY.sort.name(c.label)) : order[at]?.desc ? COPY.sort.high(c.label) : COPY.sort.low(c.label);
            return (
              <button key={c.key} type="button" aria-pressed={at >= 0} onClick={() => setOrder((list) => nextSort(list, c.key))} className={chip(at >= 0)}>
                {at >= 0 && <span className="flex size-5 items-center justify-center rounded-full bg-primary text-[0.8em] text-primary-foreground tabular-nums">{at + 1}</span>}
                {label}
              </button>
            );
          })}
        </Group>
      </div>
      <div className="flex gap-2 border-t p-4">
        <button
          type="button"
          onClick={() => {
            setDraft(NO_FILTER);
            setOrder([]);
          }}
          className="h-control rounded-lg border border-input px-4 font-medium whitespace-nowrap transition-colors duration-150 hover:bg-accent"
        >
          {COPY.filter.reset}
        </button>
        <button type="submit" className="h-control flex-1 rounded-lg bg-primary font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90">
          {COPY.filter.apply}
        </button>
      </div>
    </form>
  );
}

const Group = ({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) => (
  <fieldset className={className}>
    <legend className="mb-2 font-semibold">{title}</legend>
    {note && <p className="-mt-1 mb-2 break-keep text-body-xs text-muted-foreground">{note}</p>}
    <div className="flex flex-wrap gap-2">{children}</div>
  </fieldset>
);

const chip = (on: boolean) =>
  cn('flex h-control cursor-pointer items-center gap-1 rounded-md border px-3 whitespace-nowrap transition-colors duration-150', on ? 'border-primary bg-accent font-semibold text-primary' : 'border-input hover:bg-accent');

/** 여러 개를 고르는 조각. 고른 것은 색과 체크 표시로 함께 알린다 */
const Chip = ({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) => (
  <label className={cn(chip(checked), 'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary')}>
    <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
    {checked && <CheckIcon aria-hidden="true" className="size-4" />}
    {children}
  </label>
);
