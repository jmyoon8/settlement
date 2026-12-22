'use client';

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react';
import { CloseButton } from '@/components/common/close-button';
import { LoadingBar } from '@/components/common/load-state';
import { ENTRY, FORM } from '@/components/prescription/copy';
import { amountOf, amountText, monthBefore, sameInput } from '@/components/prescription/entries';
import { AmountInput, Field, HospitalInput, Picker } from '@/components/prescription/fields';
import { FormDialog, useUnsaved } from '@/components/prescription/form-dialog';
import { primaryButton, secondaryButton } from '@/components/styles';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ApiError } from '@/lib/api';
import { addPrescription, editPrescription, newRequestId, requestPrescriptions, type Added, type Prescription, type PrescriptionInput, type Prescriptions } from '@/lib/prescription-api';
import type { EntryView } from '@/lib/routes';
import { cn } from '@/lib/utils';
import { monthText, won } from '@/views/format';

/** 창은 하나뿐이라 칸의 ID 를 정해 둔다 */
const ID = { dealerId: 'entry-dealer', pharmaId: 'entry-pharma', hospital: 'entry-hospital', amount: 'entry-amount', verified: 'entry-verified' } as const;
/** Enter 로 넘어가는 차례. 마지막 칸에서는 저장한다 */
const ORDER: string[] = [ID.dealerId, ID.pharmaId, ID.hospital, ID.amount];

/** 금액은 치는 중인 글자로 둔다 */
type Draft = Omit<PrescriptionInput, 'amount'> & { amount: string };
type Key = keyof Draft;
type Errors = { [K in Key]?: string | undefined };

/** API 의 오류가 어느 칸의 것인지. 여기에 없는 오류는 단추 위에 보인다 */
const FIELD_OF: Record<string, Key> = {
  dealer_invalid: 'dealerId', pharma_invalid: 'pharmaId', pair_invalid: 'pharmaId',
  hospital_invalid: 'hospital', amount_invalid: 'amount', line_out_of_range: 'amount', verified_invalid: 'verified',
};

const BLANK: Draft = { dealerId: '', pharmaId: '', hospital: '', amount: '', verified: false };
const draftOf = ({ dealerId, pharmaId, hospital, amount, verified }: PrescriptionInput): Draft => ({ dealerId, pharmaId, hospital, amount: amountText(String(amount)), verified });
const inputOf = (draft: Draft): PrescriptionInput => ({ ...draft, amount: amountOf(draft.amount) });
const differs = (a: Draft, b: Draft) => (Object.keys(BLANK) as Key[]).some((key) => a[key] !== b[key]);

function focusOn(id: string) {
  const el = document.getElementById(id);
  el?.focus();
  if (el instanceof HTMLInputElement && el.type !== 'checkbox') el.select();
}

type Props = {
  view: EntryView;
  data: Prescriptions | undefined;
  /** 'new' 면 등록, 처방이면 그 처방의 수정, 없으면 닫힌 창이다 */
  target: Prescription | 'new' | null;
  onClose: () => void;
  onSaved: (saved: Prescription) => void;
  /** 목록을 새로 받는다 */
  onReload: () => void;
  /** 저장하려는 사이에 확정되었다. 저장되지 않은 것을 적은 문장을 넘긴다 */
  onConfirmed: (message: string) => void;
  /** 닫은 뒤 초점을 둘 곳. null 이면 연 단추로 돌아간다 */
  finalFocus: () => HTMLElement | null;
};

/** 처방 등록과 수정이 함께 쓰는 창 */
export function EntryDialog({ target, data, onClose, finalFocus, ...form }: Props) {
  return (
    <FormDialog open={!!target && !!data} onClose={onClose} first={ID.dealerId} finalFocus={finalFocus} className="sm:max-w-lg">
      {({ onDirty, close, settle }) =>
        target &&
        data && (
          <EntryForm
            {...form}
            data={data}
            target={target}
            onDirty={onDirty}
            onDone={target === 'new' ? settle : close}
            onConfirmed={(message) => {
              close();
              form.onConfirmed(message);
            }}
          />
        )
      }
    </FormDialog>
  );
}

type FormProps = Omit<Props, 'data' | 'target' | 'onClose' | 'finalFocus'> & { data: Prescriptions; target: Prescription | 'new'; onDirty: (dirty: boolean) => void; onDone: () => void };

/** 창을 열 때마다 새로 만들어진다. 창이 열린 동안 목록이 새로 와도 치던 것은 그대로다 */
function EntryForm({ view, data, target, onDirty, onDone, onSaved, onReload, onConfirmed }: FormProps) {
  // 목록을 새로 받다가 실패해도 고를 이름은 남아 있어야 한다
  const [{ dealers, pharmas }] = useState(data);
  /** 고치는 처방. 겹친 수정이면 새로 받은 것으로 바뀐다. 보낼 판(version)이 여기에 있다 */
  const [base, setBase] = useState(target === 'new' ? null : target);
  /** 저장된 내용. 이것과 다르면 저장하지 않은 것이 있다 */
  const [start, setStart] = useState(base ? draftOf(base) : BLANK);
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState<Added[]>([]);
  const [pending, setPending] = useState(false);
  const [past, setPast] = useState<string[]>([]);
  // 두 번 누르면 다시 그리기 전에 둘째 것이 온다. 상태로는 막지 못한다
  const sending = useRef(false);
  const alive = useRef(false);
  const requestId = useRef('');

  const changed = differs(draft, start);
  useUnsaved(changed || pending, onDirty);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // 새 달에는 아직 거래처가 없다. 앞달에 쓴 이름도 제안한다. 받지 못해도 직접 칠 수 있다
  const { role, dealerId, month } = view;
  useEffect(() => {
    const ctrl = new AbortController();
    requestPrescriptions({ role, dealerId, month: monthBefore(month) }, ctrl.signal)
      .then(({ prescriptions }) => !ctrl.signal.aborted && setPast(prescriptions.map((p) => p.hospital)))
      .catch(() => {});
    return () => ctrl.abort();
  }, [role, dealerId, month]);
  const hospitals = [...new Set([...data.prescriptions, ...saved].map((p) => p.hospital).concat(past))];

  function change<K extends Key>(key: K, value: Draft[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    // 딜러와 제약사의 짝이 틀린 오류는 딜러를 바꿔도 풀린다
    setErrors((e) => ({ ...e, [key]: undefined, ...(key === 'dealerId' && { pharmaId: undefined }) }));
  }

  function done(now: Added) {
    onSaved(now);
    onDone();
    if (base) return;
    // 이어서 넣기 쉽게 딜러, 제약사, 확인 여부는 둔다
    const next = { ...draft, hospital: '', amount: '' };
    setDraft(next);
    setStart(next);
    setSaved((list) => [now, ...list]);
    requestId.current = '';
    focusOn(ID.hospital);
  }

  const closed = ENTRY.closed(draft.hospital, `${draft.amount}${FORM.won}`);

  /** 다른 사람이 먼저 고쳤다. 최신 것을 받아 치던 것과 견주어 보인다 */
  async function compare(input: PrescriptionInput, message: string) {
    const fresh = await requestPrescriptions(view).catch(() => null);
    if (!alive.current) return;
    if (fresh?.status === 'confirmed') return onConfirmed(closed);
    const now = fresh?.prescriptions.find((p) => p.id === base?.id);
    // 저장은 되었는데 답이 끊겨 다시 보낸 것이다. 겹친 것이 아니다
    if (now && sameInput(now, input)) return done(now);
    if (now) {
      setBase(now);
      setStart(draftOf(now));
      setConflict(true);
    }
    setNotice(message);
    onReload();
  }

  async function failed(error: unknown, input: PrescriptionInput) {
    const { code, message } = error instanceof ApiError ? error : { code: '', message: '' };
    if (code === 'month_confirmed') return onConfirmed(closed);
    if (code === 'prescription_changed') return compare(input, message);
    const field = FIELD_OF[code];
    if (field) {
      setErrors({ [field]: message });
      return focusOn(ID[field]);
    }
    setNotice(message || FORM.lost);
    // 답을 받지 못했거나 이미 저장된 것이면 목록이 달라졌을 수 있다
    onReload();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (base && !changed) return onDone();
    sending.current = true;
    setPending(true);
    setErrors({});
    setNotice('');
    // 저장될 때까지 같은 번호를 보낸다. 답이 끊겨 다시 보내도 처방은 하나다
    requestId.current ||= newRequestId();
    const input = inputOf(draft);
    try {
      const now = await (base ? editPrescription(view, base.id, input, base.version) : addPrescription(view, input, requestId.current));
      if (alive.current) done(now);
      else onReload();
    } catch (error) {
      // 저장하지 않고 닫은 뒤에 온 답이다. 확정되었을 수도 있어 목록만 새로 받는다
      if (alive.current) await failed(error, input);
      else onReload();
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  function next(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const to = ORDER[ORDER.indexOf((e.target as HTMLElement).id) + 1];
    if (!to || !ORDER.includes((e.target as HTMLElement).id)) return;
    e.preventDefault();
    focusOn(to);
  }

  const nameOf = (list: { id: string; name: string }[], id: string) => list.find((n) => n.id === id)?.name ?? '';
  const field = <K extends Exclude<Key, 'verified'>>(key: K, text = start[key] as string) => ({ id: ID[key], error: errors[key], now: conflict && draft[key] !== start[key] ? text : undefined });
  const control = <K extends Exclude<Key, 'verified'>>(key: K) => ({ id: ID[key], value: draft[key], onChange: (value: string) => change(key, value as Draft[K]), invalid: !!errors[key], readOnly: pending });
  const [recent] = saved;

  return (
    <form noValidate onSubmit={save} onKeyDown={next} aria-busy={pending} className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between gap-4 p-4 pb-2 pl-6">
        <div>
          <DialogTitle className="text-heading-sm font-bold">{base ? FORM.edit : FORM.add}</DialogTitle>
          <DialogDescription className="text-body-sm">{monthText(month)}</DialogDescription>
        </div>
        <CloseButton />
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-1 pb-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field {...field('dealerId', nameOf(dealers, start.dealerId))} label={ENTRY.dealer}>
            <Picker {...control('dealerId')} label={ENTRY.dealer} names={dealers} />
          </Field>
          <Field {...field('pharmaId', nameOf(pharmas, start.pharmaId))} label={ENTRY.pharma}>
            <Picker {...control('pharmaId')} label={ENTRY.pharma} names={pharmas} />
          </Field>
        </div>
        <Field {...field('hospital')} label={ENTRY.hospital}>
          <HospitalInput {...control('hospital')} names={hospitals} />
        </Field>
        <Field {...field('amount', `${start.amount}${FORM.won}`)} label={ENTRY.amount}>
          <AmountInput {...control('amount')} />
        </Field>
        <div className="flex flex-col">
          <label className="flex min-h-control w-fit cursor-pointer items-center gap-2 font-medium">
            <input
              id={ID.verified}
              type="checkbox"
              checked={draft.verified}
              onChange={(e) => !pending && change('verified', e.target.checked)}
              aria-describedby={`${ID.verified}-note`}
              className="size-5 shrink-0 accent-primary"
            />
            {FORM.verified}
          </label>
          <div id={`${ID.verified}-note`} className="flex flex-col gap-1 text-body-xs text-muted-foreground">
            <p>{FORM.verifiedHint}</p>
            {errors.verified && <p className="text-destructive">{errors.verified}</p>}
            {conflict && draft.verified !== start.verified && <p className="text-warning">{FORM.now(ENTRY.verifiedText(start.verified))}</p>}
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3 border-t p-4 sm:px-6">
        {notice && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-destructive">{notice}</p>
            {conflict && (
              <>
                <p>{FORM.kept}</p>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(start);
                    setConflict(false);
                    setNotice('');
                    focusOn(ID.dealerId);
                  }}
                  className={secondaryButton}
                >
                  {FORM.useNow}
                </button>
              </>
            )}
          </div>
        )}
        {/* 한 줄 자리를 잡아 둔다. 저장할 때마다 칸과 단추가 밀리지 않는다 */}
        {!base && !notice && (
          <div role="status" className="flex flex-col gap-1 text-body-xs text-muted-foreground">
            <div className="flex min-h-6 min-w-0 items-center gap-1">
              {recent ? (
                <>
                  <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0 text-success" />
                  <span className="min-w-0 truncate text-foreground">{recent.hospital}</span>
                  <span className="shrink-0 text-foreground">{FORM.saved(won(recent.amount), saved.length)}</span>
                </>
              ) : (
                <span className="max-sm:hidden">{FORM.keys}</span>
              )}
            </div>
            {recent?.duplicate && (
              <p className="flex gap-1 text-warning">
                <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {FORM.duplicate}
              </p>
            )}
          </div>
        )}
        {/* disabled 로 끄면 누른 키보드 초점이 사라진다. 두 번 눌리는 것은 save 가 막는다 */}
        <button type="submit" aria-disabled={pending} className={cn(primaryButton, 'h-control w-full aria-disabled:cursor-default aria-disabled:bg-primary/70 aria-disabled:delay-150')}>
          {FORM.save}
        </button>
      </div>
      {pending && <LoadingBar />}
    </form>
  );
}
