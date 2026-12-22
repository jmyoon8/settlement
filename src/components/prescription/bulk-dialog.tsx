'use client';

import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { CircleCheckIcon, TriangleAlertIcon } from 'lucide-react';
import { CloseButton } from '@/components/common/close-button';
import { LoadingBar } from '@/components/common/load-state';
import { LineList, type Line } from '@/components/prescription/bulk-lines';
import { BULK, ENTRY, FORM } from '@/components/prescription/copy';
import { keyOf, textOf } from '@/components/prescription/entries';
import { FormDialog, useUnsaved } from '@/components/prescription/form-dialog';
import { primaryButton, secondaryButton } from '@/components/styles';
import { DialogClose, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ApiError } from '@/lib/api';
import { pasteRows, type PasteRow } from '@/lib/paste-rows';
import { addPrescriptions, BULK_ITEMS, newRequestId, type Prescriptions } from '@/lib/prescription-api';
import type { EntryView } from '@/lib/routes';
import { cn } from '@/lib/utils';
import { monthText, won } from '@/views/format';

const TEXT = 'bulk-text';

/** 틀린 칸이 몇째인지. 여기에 없으면 줄 전체의 일이다 */
const CELL_OF: Record<string, number> = {
  dealer_unknown: 0, dealer_ambiguous: 0, dealer_invalid: 0,
  pharma_unknown: 1, pharma_ambiguous: 1, pharma_invalid: 1, pair_invalid: 1,
  hospital_invalid: 2, amount_invalid: 3, line_out_of_range: 3, verified_invalid: 4,
};

type Props = {
  view: EntryView;
  data: Prescriptions | undefined;
  open: boolean;
  onClose: () => void;
  /** 저장한 처방의 ID */
  onSaved: (ids: string[]) => void;
  onReload: () => void;
  /** 저장하려는 사이에 확정되었다. 저장되지 않은 것을 적은 문장을 넘긴다 */
  onConfirmed: (message: string) => void;
};

/** 엑셀에서 복사한 표를 붙여 넣어 여러 건을 한 번에 등록하는 창. 저장하기 전에 줄마다 맞는지 보인다 */
export function BulkDialog({ open, data, onClose, ...form }: Props) {
  return (
    <FormDialog open={open && !!data} onClose={onClose} first={TEXT} className="sm:max-w-4xl">
      {({ onDirty, close, settle }) =>
        data && (
          <BulkForm
            {...form}
            data={data}
            onDirty={onDirty}
            onDone={settle}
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

type Refusal = { code: string; message: string };
type Good = Extract<PasteRow, { input: unknown }>;
type Wrong = { row: number; cells: string[] } & Refusal;
type Result = { saved: number; same: Good[]; left: Wrong[] };
type FormProps = Omit<Props, 'data' | 'open' | 'onClose'> & { data: Prescriptions; onDirty: (dirty: boolean) => void; onDone: () => void };

/** 창을 열 때마다 새로 만들어진다 */
function BulkForm({ view, data, onDirty, onDone, onSaved, onReload, onConfirmed }: FormProps) {
  // 저장한 뒤 목록이 새로 와도 줄을 다시 읽지 않는다
  const [{ dealers, pharmas, prescriptions }] = useState(data);
  const [text, setText] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  /** 서버가 거절한 줄과 까닭. 고치지 않은 줄을 또 보내지 않고, 까닭도 계속 보인다 */
  const [refused, setRefused] = useState<ReadonlyMap<string, Refusal>>(new Map());
  const [notice, setNotice] = useState('');
  /** 보냈는데 저장되었는지 모른다. 이때 글을 바꾸면 이미 저장된 줄이 새 번호로 또 저장되므로, 그대로 다시 보내게만 한다 */
  const [unsure, setUnsure] = useState(false);
  const [pending, setPending] = useState(false);
  // 두 번 누르면 다시 그리기 전에 둘째 것이 온다. 상태로는 막지 못한다
  const sending = useRef(false);
  const alive = useRef(false);
  /** 줄 → 요청 번호. 글이 바뀔 때까지 같은 것을 보낸다. 답이 끊겨 다시 보내도 한 줄에 처방 하나다 */
  const requestIds = useRef(new Map<number, string>());

  const { good, wrong } = useMemo(() => {
    const good: Good[] = [];
    const wrong: Wrong[] = [];
    for (const line of pasteRows(text, { dealers, pharmas, prescriptions })) {
      if ('code' in line) {
        wrong.push({ ...line, message: BULK.wrong[line.code] });
        continue;
      }
      const refusal = refused.get(keyOf(line));
      if (refusal) wrong.push({ ...line, ...refusal });
      else good.push(line);
    }
    return { good, wrong };
  }, [text, dealers, pharmas, prescriptions, refused]);

  const lineOf = useMemo(() => {
    const names = new Map([...dealers, ...pharmas].map(({ id, name }) => [id, name]));
    return {
      good: ({ row, input }: Good): Line => ({ row, cells: [names.get(input.dealerId) ?? '', names.get(input.pharmaId) ?? '', input.hospital, won(input.amount)], verified: input.verified }),
      wrong: ({ row, cells, code, message }: Wrong): Line => ({ row, cells, wrong: { at: CELL_OF[code], message } }),
    };
  }, [dealers, pharmas]);
  const lines = useMemo(() => ({ good: good.map(lineOf.good), wrong: wrong.map(lineOf.wrong) }), [good, wrong, lineOf]);
  // 500줄을 다시 그리는 동안에도 글자는 바로 쳐진다. 건수와 저장은 늘 지금 글의 것이다
  const preview = useDeferredValue(lines);

  useUnsaved(pending || (result ? result.left.length > 0 : !!text.trim()), onDirty);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  function write(next: string) {
    setText(next);
    setNotice('');
    requestIds.current.clear();
  }

  const over = good.length > BULK_ITEMS;
  const ready = good.length > 0 && !over;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    if (!ready) return document.getElementById(TEXT)?.focus();
    sending.current = true;
    setPending(true);
    setNotice('');
    const ids = requestIds.current;
    for (const { row } of good) if (!ids.has(row)) ids.set(row, newRequestId());
    try {
      const results = await addPrescriptions(view, good.map(({ row, input }) => ({ ...input, requestId: ids.get(row)! })));
      if (!alive.current) return onReload();
      const saved: string[] = [];
      const same: Good[] = [];
      const left = [...wrong];
      // 답은 보낸 차례다
      good.forEach((line, i) => {
        const one = results[i]!;
        if ('error' in one) return left.push({ ...line, ...one.error });
        saved.push(one.prescription.id);
        if (one.duplicate) same.push(line);
      });
      setUnsure(false);
      setResult({ saved: saved.length, same, left: left.sort((a, b) => a.row - b.row) });
      onDone();
      onSaved(saved);
    } catch (error) {
      // 저장하지 않고 닫은 뒤에 온 답이다. 들어갔을 수도 있어 목록만 새로 받는다
      if (!alive.current) return onReload();
      const { code, message } = error instanceof ApiError ? error : { code: '', message: '' };
      if (code === 'month_confirmed') return onConfirmed(BULK.closed(good.length, unsure));
      // 자료를 읽지 못했다는 답도 저장을 마치는 순간에 끊긴 것일 수 있다
      const lost = unsure || !code || code === 'data_unavailable';
      setUnsure(lost);
      setNotice(lost ? FORM.lost : message);
      onReload();
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  /** 저장된 줄을 빼고 남은 줄만으로 다시 시작한다 */
  function again({ left }: Result) {
    flushSync(() => {
      // 줄 번호는 새 글에서 다시 센다
      setRefused(new Map(left.map(({ code, message, ...line }) => [keyOf(line), { code, message }])));
      write(textOf(text, left));
      setResult(null);
    });
    document.getElementById(TEXT)?.focus();
  }

  const title = (
    <div className="flex items-center justify-between gap-4 p-4 pb-2 pl-6">
      <div>
        <DialogTitle className="text-heading-sm font-bold">{BULK.title}</DialogTitle>
        <DialogDescription className="text-body-sm">{monthText(view.month)}</DialogDescription>
      </div>
      <CloseButton />
    </div>
  );

  if (result) {
    const { saved, same, left } = result;
    const Icon = saved ? CircleCheckIcon : TriangleAlertIcon;
    return (
      <div className="flex min-h-0 flex-col">
        {title}
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pt-1 pb-6">
          {/* 누른 저장 단추가 사라지므로 초점을 결과로 옮긴다. 화면 낭독기도 이것을 읽는다 */}
          <p ref={focusOnce} tabIndex={-1} className="flex items-center gap-2 text-body-md font-bold outline-none!">
            <Icon aria-hidden="true" className={cn('size-5 shrink-0', saved ? 'text-success' : 'text-warning')} />
            {BULK.saved(saved, left.length)}
          </p>
          {left.length > 0 && <LineList title={BULK.left(left.length)} lines={left.map(lineOf.wrong)} />}
          {same.length > 0 && <LineList title={BULK.same(same.length)} desc={BULK.sameDesc} lines={same.map(lineOf.good)} />}
        </div>
        <div className="flex flex-wrap gap-2 border-t p-4 sm:px-6">
          {left.length > 0 ? (
            <button type="button" onClick={() => again(result)} className={cn(primaryButton, 'h-control flex-1 px-4 whitespace-nowrap')}>
              {BULK.fix(left.length)}
            </button>
          ) : (
            <>
              <DialogClose className={cn(primaryButton, 'h-control flex-1 px-4 whitespace-nowrap')}>{BULK.close}</DialogClose>
              <button type="button" onClick={() => again(result)} className={secondaryButton}>
                {BULK.more}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={save} aria-busy={pending} className="flex min-h-0 flex-col">
      {title}
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pt-1 pb-6">
        <div className="flex flex-col gap-1">
          <label htmlFor={TEXT} className="font-medium">
            {BULK.text}
          </label>
          <p id={`${TEXT}-note`} className="text-body-xs text-muted-foreground">
            {BULK.hint}
          </p>
          <textarea
            id={TEXT}
            value={text}
            onChange={(e) => write(e.target.value)}
            readOnly={pending || unsure}
            aria-describedby={`${TEXT}-note`}
            placeholder={BULK.placeholder}
            spellCheck={false}
            autoComplete="off"
            wrap="off"
            rows={text ? 4 : 7}
            className="mt-1 w-full shrink-0 resize-y rounded-lg border border-input bg-card px-3 py-2 [tab-size:24] placeholder:text-muted-foreground read-only:bg-muted"
          />
        </div>
        {preview.wrong.length > 0 && <LineList title={BULK.bad(preview.wrong.length)} lines={preview.wrong} />}
        {good.filter(line => line.similar).map(line => <p key={line.row} role='note'>{line.row}행의 거래처와 비슷한 이름 «{line.similar}»이 있습니다. 이름이 다르면 최소 정산 금액을 따로 계산합니다.</p>)}{preview.good.length > 0 && <LineList title={BULK.good(preview.good.length)} lines={preview.good} />}
      </div>
      <div className="flex flex-col gap-3 border-t p-4 sm:px-6">
        {notice && (
          <p role="alert" className="text-destructive">
            {notice}
          </p>
        )}
        <p role="status" className={cn('text-body-xs', over ? 'text-destructive' : 'text-muted-foreground')}>
          {over ? BULK.over(good.length, BULK_ITEMS) : text.trim() ? BULK.count(good.length, wrong.length) : BULK.none}
        </p>
        {/* disabled 로 끄면 누른 키보드 초점이 사라진다. 두 번 눌리는 것은 save 가 막는다 */}
        <button type="submit" aria-disabled={pending || !ready} className={cn(primaryButton, 'h-control w-full aria-disabled:cursor-default aria-disabled:bg-primary/70')}>
          {ready ? BULK.save(good.length, wrong.length) : ENTRY.save}
        </button>
      </div>
      {pending && <LoadingBar />}
    </form>
  );
}

const focusOnce = (el: HTMLElement | null) => el?.focus();
