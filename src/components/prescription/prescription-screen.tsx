'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PlusIcon } from 'lucide-react';
import { LoadError, LoadingBar } from '@/components/common/load-state';
import { MonthPicker } from '@/components/common/month-picker';
import { SearchBox } from '@/components/common/search-box';
import { ConfirmBadge } from '@/components/common/status-badge';
import { TopButton } from '@/components/common/top-button';
import { COPY } from '@/components/copy';
import { BulkDialog } from '@/components/prescription/bulk-dialog';
import { ENTRY } from '@/components/prescription/copy';
import { entriesOf, narrow, readConditions, writeConditions, type Conditions } from '@/components/prescription/entries';
import { EntryDialog } from '@/components/prescription/entry-dialog';
import { EntryCards, EntryTable } from '@/components/prescription/entry-list';
import { usePrescriptions } from '@/components/prescription/use-prescriptions';
import { card, main, primaryButton, secondaryButton, toolbarButton } from '@/components/styles';
import { Skeleton } from '@/components/ui/skeleton';
import { widthKey } from '@/lib/column-width';
import type { Prescription } from '@/lib/prescription-api';
import type { EntryView } from '@/lib/routes';
import { cn } from '@/lib/utils';

const NONE: ReadonlySet<string> = new Set();

/** 처방 담당의 한 달. 달이 바뀌면 새로 만들어진다 */
export function PrescriptionScreen({ view }: { view: EntryView }) {
  // ? 뒤는 브라우저만 안다. 미리 만든 HTML 에는 조건이 없는 빈 틀을 둔다
  return (
    <Suspense fallback={<PrescriptionList view={view} search="" />}>
      <PrescriptionsAt view={view} />
    </Suspense>
  );
}

const PrescriptionsAt = ({ view }: { view: EntryView }) => <PrescriptionList view={view} search={useSearchParams().toString()} />;

function PrescriptionList({ view, search }: { view: EntryView; search: string }) {
  const { month } = view;
  const { data, loading, error, reload } = usePrescriptions(view);
  const conditions = readConditions(search);
  const { q, unverified } = conditions;
  const [target, setTarget] = useState<Prescription | 'new' | 'bulk' | null>(null);
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(NONE);
  /** 입력하는 사이에 확정되어 저장하지 못했다는 문장. 있으면 새 목록이 오기 전에도 읽기만 된다 */
  const [lost, setLost] = useState('');
  const add = useRef<HTMLButtonElement>(null);
  /** 저장하면 목록에서 빠질 줄의 다음 처방. 창을 닫은 뒤 초점이 여기로 간다 */
  const nextId = useRef<string | null>(null);

  // 떠나면 열어 둔 창과 알림을 비운다. Next 가 화면을 숨겨 두었다가 되살린다
  useEffect(
    () => () => {
      setTarget(null);
      setSavedIds(NONE);
      setLost('');
    },
    [month],
  );

  const all = useMemo(() => (data ? entriesOf(data) : []), [data]);
  const shown = narrow(all, { q, unverified });
  const names = useMemo(
    () => [
      ...(data?.dealers ?? []).map((d) => ({ label: d.name, kind: ENTRY.dealer })),
      ...(data?.pharmas ?? []).map((p) => ({ label: p.name, kind: ENTRY.pharma })),
      ...[...new Set(data?.prescriptions.map((p) => p.hospital))].map((label) => ({ label, kind: ENTRY.hospital })),
    ],
    [data],
  );

  /** 조건은 주소에 적고 방문 기록을 남긴다. 화면은 주소를 다시 읽어 바뀐다 */
  function move(next: Partial<Conditions>) {
    const to = writeConditions({ ...readConditions(window.location.search), ...next });
    if (to !== writeConditions(readConditions(window.location.search))) window.history.pushState(null, '', window.location.pathname + (to && `?${to}`));
  }

  function onSaved(now: Prescription) {
    setSavedIds(new Set([now.id]));
    // 「미확인만 보기」에서 확인으로 바꾸면 그 줄이 사라진다. 이어서 다음 줄을 고치게 한다
    const at = shown.findIndex((e) => e.id === now.id);
    if (at >= 0 && unverified && now.verified) nextId.current = (shown[at + 1] ?? shown[at - 1])?.id ?? '';
    reload();
  }

  function onConfirmed(message: string) {
    setLost(message);
    reload();
  }

  function finalFocus() {
    const id = nextId.current;
    nextId.current = null;
    if (id === null) return null;
    // 표와 카드에 같은 단추가 있고 하나만 보인다
    return [...document.querySelectorAll<HTMLElement>('[data-edit]')].find((el) => el.dataset.edit === id && el.offsetParent) ?? add.current;
  }

  // 달을 넘기는 동안에는 앞 달의 목록이 보인다. 그 줄을 이 달의 것으로 고치지 않게 막는다
  const current = data?.month === month;
  const confirmed = !!lost || data?.status === 'confirmed';
  const canEdit = current && !confirmed;
  const open = (next: Prescription | 'new' | 'bulk') => {
    setSavedIds(NONE);
    setTarget(next);
  };
  const list = { entries: shown, savedIds, onEdit: confirmed ? undefined : (e: Prescription) => canEdit && open(e) };
  const left = all.filter((e) => !e.verified).length;
  const found = unverified || !!q;

  if (error && !current) return <LoadError role={view.role} message={error} onRetry={reload} />;

  return (
    <main data-role={view.role} data-cols="few" aria-busy={loading} className={main}>
      <p role="status" className="sr-only">
        {current && !loading ? ENTRY.loaded(shown.length) : ENTRY.loading}
      </p>
      {loading && <LoadingBar />}

      <section aria-label={ENTRY.list} className={card}>
        {/* 좁은 화면의 차례: 언제 → 등록 → 찾기 → 목록. 표가 들어가는 폭에서는 한 줄로 펴고, 글자가 커서 모자라면 단추가 다음 줄로 간다 */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-3 p-4 pb-2 fits-table:min-h-14 fits-table:justify-end fits-table:gap-y-2 fits-table:px-6 fits-table:py-2">
          <h2 className="order-3 flex items-center gap-2 text-body-md font-bold whitespace-nowrap fits-table:order-none">
            {data ? <span>처방 {ENTRY.count(shown.length, all.length)}</span> : <Skeleton className="h-5 w-20" />}
            {data && <ConfirmBadge status={confirmed ? 'confirmed' : 'draft'} />}
          </h2>
          <div className="order-2 flex w-full min-w-0 gap-2 fits-table:order-none fits-table:ml-auto fits-table:w-auto fits-table:min-w-68 fits-table:flex-1 fits-table:justify-end">
            <SearchField key={q} q={q} names={names} onSearch={(name) => move({ q: name })} />
            <button
              type="button"
              aria-pressed={unverified}
              onClick={() => move({ unverified: !unverified })}
              className={cn(toolbarButton, 'shrink-0 gap-1 border-input', unverified && 'border-primary bg-accent text-primary')}
            >
              {ENTRY.onlyUnverified}
              {left > 0 && <span className="font-bold tabular-nums">{left}</span>}
            </button>
          </div>
          <MonthPicker view={view} search={writeConditions(conditions)} className="order-first w-full fits-table:order-none fits-table:w-auto" />
          {!confirmed && (
            <div className="order-1 flex w-full gap-2 fits-table:order-none fits-table:w-auto">
              <button ref={add} type="button" disabled={!canEdit} onClick={() => open('new')} className={cn(primaryButton, 'flex h-control flex-1 items-center justify-center gap-1 px-4 whitespace-nowrap disabled:bg-primary/70 fits-table:h-control-sm fits-table:rounded-md fits-table:px-3 fits-table:text-body-xs')}>
                <PlusIcon aria-hidden="true" className="size-4" />
                {ENTRY.add}
              </button>
              <button type="button" disabled={!canEdit} onClick={() => open('bulk')} className={cn(toolbarButton, 'h-control rounded-lg border-input disabled:text-muted-foreground fits-table:h-control-sm fits-table:rounded-md')}>
                {ENTRY.bulk}
              </button>
            </div>
          )}
        </div>
        {found && <Applied text={[q && COPY.search.desc(q), unverified && ENTRY.verifiedText(false)].filter(Boolean).join(' · ')} onReset={() => move({ q: '', unverified: false })} />}
        {confirmed && <p className="border-t px-4 py-3 text-muted-foreground fits-table:px-6">{ENTRY.readOnly(data?.confirmedAt)}</p>}
        {lost && (
          <p role="alert" className="px-4 pb-3 text-destructive fits-table:px-6">
            {lost}
          </p>
        )}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-destructive fits-table:px-6">
            {error}
            <button type="button" onClick={reload} className={cn(secondaryButton, 'text-foreground')}>
              {COPY.retry}
            </button>
          </div>
        )}
        {!data ? (
          <ListSkeleton />
        ) : shown.length === 0 ? (
          <div className="flex flex-col gap-1 border-t px-4 py-16 text-center">
            <p className="font-bold">{found ? ENTRY.notFound.title : ENTRY.empty.title}</p>
            <p className="text-muted-foreground">{found ? ENTRY.notFound.desc : confirmed ? ENTRY.empty.readOnly : ENTRY.empty.desc}</p>
          </div>
        ) : (
          <>
            <div className="hidden border-t fits-table:block">
              <EntryTable {...list} widthKey={widthKey('prescriptions', view)} />
            </div>
            <div className="sm:overflow-hidden sm:rounded-b-xl fits-table:hidden">
              <EntryCards {...list} />
            </div>
          </>
        )}
      </section>

      <EntryDialog
        view={view}
        data={data}
        target={target === 'bulk' ? null : target}
        onClose={() => setTarget(null)}
        onSaved={onSaved}
        onReload={reload}
        onConfirmed={onConfirmed}
        finalFocus={finalFocus}
      />
      <BulkDialog
        view={view}
        data={data}
        open={target === 'bulk'}
        onClose={() => setTarget(null)}
        onSaved={(ids) => {
          setSavedIds(new Set(ids));
          reload();
        }}
        onReload={reload}
        onConfirmed={onConfirmed}
      />
      <TopButton className="fits-table:hidden" />
    </main>
  );
}

/** 정산 내역과 같은 검색칸. 치는 동안에는 맞는 이름만 보이고, 고르거나 다 지워야 목록이 바뀐다 */
function SearchField({ q, names, onSearch }: { q: string; names: { label: string; kind: string }[]; onSearch: (q: string) => void }) {
  // null 이면 주소의 검색어를 보인다
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <SearchBox
      role="prescriber"
      cols="few"
      label={ENTRY.search}
      value={typed ?? q}
      names={names}
      onType={setTyped}
      onSearch={(name) => {
        setTyped(name);
        onSearch(name);
      }}
    />
  );
}

const Applied = ({ text, onReset }: { text: string; onReset: () => void }) => (
  <div className="flex items-center border-t px-4 text-body-xs fits-table:px-6">
    <p className="min-w-0 truncate text-muted-foreground">
      <span className="sr-only">{COPY.filter.on}: </span>
      {text}
    </p>
    <button type="button" onClick={onReset} className="flex h-control-sm shrink-0 items-center rounded-md px-3 font-medium text-primary transition-colors duration-150 hover:bg-accent">
      {COPY.filter.reset}
    </button>
  </div>
);

/** 자료가 오기 전의 회색 줄 */
const ListSkeleton = () => (
  <div aria-hidden="true" className="border-t">
    <div className="h-10 bg-muted" />
    {Array.from({ length: 10 }, (_, i) => (
      <div key={i} className="flex h-11 items-center border-t px-4 lg:px-6">
        <Skeleton className="h-4 w-full" />
      </div>
    ))}
  </div>
);
