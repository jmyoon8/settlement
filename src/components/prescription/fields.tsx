'use client';

import { Autocomplete } from '@base-ui/react/autocomplete';
import { Combobox } from '@base-ui/react/combobox';
import { useMemo, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { FORM } from '@/components/prescription/copy';
import { amountText, matches } from '@/components/prescription/entries';
import { cn } from '@/lib/utils';

// 입력 창의 칸. 오류와 저장된 값은 자기 칸 바로 아래에 두고 aria-describedby 로 잇는다

const input = 'h-control w-full rounded-lg border border-input bg-card px-3 text-body-md font-normal placeholder:text-body-sm placeholder:text-muted-foreground aria-invalid:border-destructive';
const popup = 'max-h-(--available-height) w-(--anchor-width) min-w-56 overflow-y-auto rounded-lg border bg-popover p-1 text-body-sm text-popover-foreground shadow-pop';
const option = 'flex min-h-control cursor-pointer items-center rounded-sm px-3 font-medium data-highlighted:bg-accent data-selected:text-primary';

type FieldProps = { id: string; label: string; error: string | undefined; /** 겹친 수정에서 지금 저장된 값 */ now: string | undefined };
/** 칸 하나가 함께 받는 것 */
type ControlProps = { id: string; value: string; onChange: (value: string) => void; invalid: boolean; readOnly: boolean };

const noteOf = (id: string) => `${id}-note`;

export const Field = ({ id, label, error, now, children }: FieldProps & { children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <label htmlFor={id} className="w-fit font-medium">
      {label}
    </label>
    {children}
    <div id={noteOf(id)} className="flex flex-col gap-1 text-body-xs empty:hidden">
      {error && <p className="text-destructive">{error}</p>}
      {now && <p className="text-warning">{FORM.now(now)}</p>}
    </div>
  </div>
);

/** 닫힌 목록에서 Escape 를 누르면 Base UI 는 칸을 비운다. 고른 이름이 사라지지 않게 막고 창이 받게 넘긴다 */
function keepOnEscape(details: { reason: string; cancel: () => void; allowPropagation: () => void }) {
  if (details.reason !== 'escape-key') return false;
  details.cancel();
  details.allowPropagation();
  return true;
}

/** 명단에서만 고르는 칸(딜러, 제약사). 첫소리로도 찾는다: ㄱㅁ → 김민수 */
export function Picker({ id, label, value, onChange, invalid, readOnly, names }: ControlProps & { label: string; names: { id: string; name: string }[] }) {
  const items = useMemo(() => Combobox.createItems(names, { getValue: (n) => n.id, getLabel: (n) => n.name }), [names]);
  return (
    <Combobox.Root
      items={items}
      value={value || null}
      onValueChange={(next, details) => {
        if (!keepOnEscape(details)) onChange(next ?? '');
      }}
      onInputValueChange={(_, details) => void keepOnEscape(details)}
      filter={(item, typed) => !typed.trim() || matches(typed, [item.name]).length > 0}
      autoHighlight
      readOnly={readOnly}
    >
      <div className="relative">
        <Combobox.Input
          id={id}
          placeholder={FORM.pick}
          aria-invalid={invalid}
          aria-describedby={noteOf(id)}
          // 고른 이름 뒤에 이어 치면 아무 이름도 맞지 않는다. 통째로 골라 두어 바로 바꾸게 한다
          onClick={(e) => e.currentTarget.select()}
          className={cn(input, 'pr-10')}
        />
        <Combobox.Trigger tabIndex={-1} aria-label={FORM.open(label)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground">
          <ChevronDownIcon aria-hidden="true" className="size-4" />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="z-50">
          <Combobox.Popup className={popup}>
            <Combobox.Empty className="px-3 py-2 text-muted-foreground empty:hidden">{FORM.none}</Combobox.Empty>
            <Combobox.List>
              {(item: { id: string; name: string }) => (
                <Combobox.Item key={item.id} value={item.id} className={option}>
                  {item.name}
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

/** 새 이름도 되는 칸(거래처). 이미 있는 이름을 보이기만 하고, 화살표나 마우스로 골라야 바뀐다. Enter 가 치던 이름을 바꾸지 않는다 */
export function HospitalInput({ id, value, onChange, invalid, readOnly, names }: ControlProps & { names: string[] }) {
  const found = matches(value, names);
  // 이미 다 친 이름 하나만 남으면 고를 것이 없다
  const items = found.length === 1 && found[0] === value ? [] : found;
  return (
    <Autocomplete.Root
      items={items}
      filter={null}
      value={value}
      onValueChange={(next, details) => {
        if (!keepOnEscape(details)) onChange(next);
      }}
      readOnly={readOnly}
    >
      <Autocomplete.Input id={id} placeholder={FORM.hospital} autoComplete="off" aria-invalid={invalid} aria-describedby={noteOf(id)} className={input} />
      {items.length > 0 && (
        <Autocomplete.Portal>
          <Autocomplete.Positioner sideOffset={4} align="start" className="z-50">
            <Autocomplete.Popup className={popup}>
              <Autocomplete.List>
                {(name: string) => (
                  <Autocomplete.Item key={name} value={name} className={option}>
                    <span className="truncate">{name}</span>
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      )}
    </Autocomplete.Root>
  );
}

/** 쉼표를 넣은 뒤 커서가 설 자리. 커서 오른쪽의 숫자 개수를 지키고, 쉼표에 닿으면 그 왼쪽에 둔다(그래야 지우기가 쉼표에서 멈추지 않는다) */
function caretIn(text: string, digitsAfter: number) {
  let at = text.length;
  for (let left = digitsAfter; at > 0 && left > 0; at--) if (text[at - 1] !== ',') left--;
  return text[at - 1] === ',' ? at - 1 : at;
}

/** 치는 동안 천 단위 쉼표가 보이는 금액 칸 */
export const AmountInput = ({ id, value, onChange, invalid, readOnly }: ControlProps) => (
  <div className="relative">
    <input
      id={id}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      readOnly={readOnly}
      aria-invalid={invalid}
      aria-describedby={noteOf(id)}
      onChange={(e) => {
        const el = e.currentTarget;
        const digitsAfter = el.value.slice(el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
        const next = amountText(el.value);
        if (next !== el.value) {
          // 여기서 바로 적어야 React 가 값을 되돌리며 커서를 끝으로 보내지 않는다
          el.value = next;
          const at = caretIn(next, digitsAfter);
          el.setSelectionRange(at, at);
        }
        onChange(next);
      }}
      className={cn(input, 'pr-9 text-right tabular-nums')}
    />
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground">
      {FORM.won}
    </span>
  </div>
);
