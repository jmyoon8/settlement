'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ChevronRightIcon, DownloadIcon } from 'lucide-react';
import { Filters } from '@/components/common/filter-bar';
import { LoadError, LoadStatus } from '@/components/common/load-state';
import { Money } from '@/components/common/money';
import { ConfirmBadge } from '@/components/common/status-badge';
import { TopButton } from '@/components/common/top-button';
import { useSettlement } from '@/components/common/use-settlement';
import { COPY, STATUS } from '@/components/copy';
import { DetailDialog } from '@/components/settlement/detail-dialog';
import { FilterDialog } from '@/components/settlement/filter-dialog';
import { Hint } from '@/components/settlement/hint';
import { SearchBox } from '@/components/settlement/search-box';
import { SettlementCards } from '@/components/settlement/settlement-cards';
import { SettlementTable } from '@/components/settlement/settlement-table';
import { useDownload } from '@/components/settlement/use-download';
import { card, main, toolbarButton } from '@/components/styles';
import { Skeleton } from '@/components/ui/skeleton';
import { NO_FILTER, readList, writeList, type Filter, type List } from '@/lib/list-query';
import { dealerLabel, type Role, type View } from '@/lib/routes';
import { filterQuery } from '@/lib/settlement-api';
import { sortRows } from '@/lib/sort';
import { cn } from '@/lib/utils';
import { cellText, won } from '@/views/format';

/** 표의 칸이 적어 좁은 화면에서도 표가 들어가는 역할 */
const columnsFew = new Set<Role>(['viewer', 'dealer']);

/** 주소 하나의 정산. 달이나 역할이 바뀌면 새로 만들어지므로 이전 역할의 자료가 남지 않는다 */
export function SettlementScreen({ view }: { view: View }) {
  // ? 뒤는 브라우저만 안다. 미리 만든 HTML 에는 조건이 없는 빈 틀을 두어 자리가 밀리지 않게 한다
  return (
    <Suspense fallback={<SettlementList view={view} search="" />}>
      <SettlementAt view={view} />
    </Suspense>
  );
}

const SettlementAt = ({ view }: { view: View }) => <SettlementList view={view} search={useSearchParams().toString()} />;

function SettlementList({ view, search }: { view: View; search: string }) {
  const { role, dealerId, month } = view;
  const list = readList(search);
  const { q, filter: chosen } = list;
  // 치는 중인 글자. null 이면 주소의 검색어를 보인다
  const [draft, setDraft] = useState<string | null>(null);
  const showDealer = role !== 'dealer';
  const query = { role, dealerId, month, filter: filterQuery({ ...chosen, dealers: showDealer ? chosen.dealers : [], q }) };
  const { data, loading, error, retry } = useSettlement('settlement', query);
  // 이 역할에게 없는 칸의 조건과 정렬은 쓰지 않는다(다른 역할이 건넨 주소). API 도 쓰지 않으므로 걸렀다고 적지도 않는다
  const has = (key: string) => !data || data.columns.some((c) => c.key === key);
  const filter: Filter = { ...chosen, dealers: showDealer ? chosen.dealers : [], met: has('thresholdMet') ? chosen.met : '' };
  const narrowed = !!(filter.dealers.length || filter.pharmas.length || filter.met);
  const found = narrowed || !!q;
  const [detail, setDetail] = useState<number | 'total' | null>(null);
  // 줄인 파일을 그 달 전체로 읽지 않게 이름에 남긴다
  const part = filter.pharmas.length || filter.met || q ? ['filtered'] : [];
  const { download, downloading, error: downloadError } = useDownload(query, `${['settlement', month, role, ...(showDealer ? filter.dealers : [dealerId]), ...part].join('-')}.csv`);

  // 떠나면 열어 둔 창과 치던 글자를 비운다
  useEffect(
    () => () => {
      setDetail(null);
      setDraft(null);
    },
    [role, dealerId, month],
  );

  /** 조건을 주소에 적는다. 화면은 주소를 다시 읽어 바뀐다. 필터는 방문 기록을 남기고(뒤로 가면 앞 조건), 정렬은 남기지 않는다 */
  function move(next: Partial<List>, how: 'pushState' | 'replaceState' = 'pushState') {
    const to = writeList({ ...readList(window.location.search), ...next });
    if (to !== writeList(readList(window.location.search))) window.history[how](null, '', window.location.pathname + (to && `?${to}`));
  }

  /** 이름을 고르거나 다 지웠을 때만 찾는다. 치는 동안에는 요청하지 않는다 */
  function searchFor(name: string) {
    setDraft(name);
    move({ q: name });
  }

  // 뒤로 가면 치던 글자를 버리고 그때의 검색어를 보인다
  useEffect(() => {
    const back = () => setDraft(null);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const focus = data?.focus ?? '';
  const sort = list.sort.filter((s) => has(s.key));
  const rows = sortRows(data?.rows ?? [], sort);
  const cols = columnsFew.has(role) ? 'few' : 'many';
  const nameOf = (id: string) => data?.options.dealers.find((d) => d.id === id)?.name ?? dealerLabel(id);
  const dealerNames = filter.dealers.map(nameOf).join(', ');
  const names = [
    ...(showDealer ? (data?.options.dealers ?? []).map((d) => ({ label: d.name, kind: COPY.filter.dealer })) : []),
    ...(data?.options.pharmas ?? []).map((label) => ({ label, kind: COPY.filter.pharma })),
    ...(data?.options.hospitals ?? []).map((label) => ({ label, kind: COPY.search.hospital })),
  ];
  const table = { columns: data?.columns ?? [], rows, focus, showDealer, found, onDetail: setDetail };

  if (error) return <LoadError role={role} message={error} onRetry={retry} />;

  return (
    <main data-role={role} data-cols={cols} aria-busy={loading} className={main}>
      <LoadStatus count={data?.rows.length} loading={loading} />

      <section
        aria-label="정산 줄"
        // 보기 전용은 칸이 셋뿐이라 표를 좁게 둔다. 이름과 금액이 멀어지지 않는다
        className={cn(card, role === 'viewer' && 'xl:w-4/5 2xl:w-3/5')}
      >
        {/* 좁은 화면의 차례: 언제 → 얼마 → 찾기 → 목록. 표가 들어가는 폭에서는 한 줄로 편다 */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-3 p-4 pb-2 fits-table:h-14 fits-table:flex-nowrap fits-table:px-6 fits-table:py-0">
          <h2 className="order-3 flex items-center gap-2 text-body-md font-bold whitespace-nowrap fits-table:order-none">
            {/* 좁은 화면에서는 탭 이름이 이미 「정산 내역」이라 건수만 보인다 */}
            {data ? <span><span className="sr-only fits-table:not-sr-only">정산 </span>{COPY.count(data.rows.length)}</span> : <Skeleton className="h-5 w-20" />}
            {data && <Hint text={STATUS[data.status].desc(data.confirmedAt)} className="no-underline"><ConfirmBadge status={data.status} /></Hint>}
          </h2>
          <div className="order-2 flex w-full min-w-0 gap-2 fits-table:order-none fits-table:ml-auto fits-table:w-auto fits-table:flex-1 fits-table:justify-end">
            <SearchBox role={role} cols={cols} label={COPY.search.label[role]} value={draft ?? q} names={names} onType={setDraft} onSearch={searchFor} />
            <FilterDialog view={view} filter={filter} sort={sort} onApply={move} options={data?.options ?? { dealers: [], pharmas: [] }} columns={data?.columns ?? []} cols={cols} />
          </div>
          <Filters view={view} search={writeList(list)} className="order-first w-full fits-table:order-none fits-table:w-auto" />
          <button
            type="button"
            onClick={() => setDetail('total')}
            disabled={!rows.length}
            className="order-1 flex w-full flex-col rounded-lg bg-primary px-4 py-3 text-left text-primary-foreground transition-colors duration-150 hover:bg-primary/90 fits-table:hidden"
          >
            <span className="flex w-full items-center justify-between gap-2 font-medium">
              {data ? `${data.columns.find((c) => c.key === focus)?.label} · ${COPY.total(rows.length, found)}` : <>&nbsp;</>}
              <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />
            </span>
            <span className="text-heading-lg font-bold whitespace-nowrap">
              {data ? <Money text={won(data.totals[focus] ?? 0)} /> : <>&nbsp;</>}
              <span className="sr-only"> {COPY.detail}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={download}
            // 잇달아 눌러도 파일은 하나만 받는다
            disabled={!data || loading || downloading}
            className={cn(toolbarButton, 'order-4 -mr-3 ml-auto gap-2 border-transparent fits-table:order-none fits-table:mx-0 fits-table:border-input')}
          >
            <DownloadIcon aria-hidden="true" className="size-4" />
            <span>
              엑셀<span className="sr-only sm:not-sr-only"> 내려받기</span>
            </span>
          </button>
        </div>
        {found && (
          <div className="flex items-center border-t px-4 text-body-xs fits-table:px-6">
            <p className="min-w-0 truncate text-muted-foreground">
              <span className="sr-only">{COPY.filter.on}: </span>
              {[q && COPY.search.desc(q), dealerNames, filter.pharmas.join(', '), filter.met && cellText('thresholdMet', filter.met === 'yes')].filter(Boolean).join(' · ')}
            </p>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                move({ q: '', filter: NO_FILTER });
              }}
              className="flex h-control-sm shrink-0 items-center rounded-md px-3 font-medium text-primary transition-colors duration-150 hover:bg-accent"
            >
              {COPY.filter.reset}
            </button>
          </div>
        )}
        {downloadError && (
          <p role="alert" className="px-4 pb-4 text-destructive lg:px-6">
            {downloadError}
          </p>
        )}
        {!data ? (
          <div aria-hidden="true" className="border-t">
            <div className="h-10 bg-muted" />
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="flex h-11 items-center border-t px-4 lg:px-6">
                <Skeleton className="h-4 w-full" />
              </div>
            ))}
          </div>
        ) : data.rows.length === 0 ? (
          <div className="flex flex-col gap-1 border-t px-4 py-16 text-center">
            <p className="font-bold">{found ? COPY.search.empty : COPY.empty.title}</p>
            <p className="text-muted-foreground">{found ? COPY.search.hint : COPY.empty.desc}</p>
          </div>
        ) : (
          <>
            <div className="hidden border-t fits-table:block">
              <SettlementTable {...table} totals={data.totals} sort={sort} onSort={(next) => move({ sort: next }, 'replaceState')} onTotal={() => setDetail('total')} />
            </div>
            <div className="sm:overflow-hidden sm:rounded-b-xl fits-table:hidden">
              <SettlementCards {...table} sort={sort} />
            </div>
          </>
        )}
      </section>

      <DetailDialog
        role={role}
        data={data}
        detail={typeof detail === 'number' ? rows[detail] : (detail ?? undefined)}
        dealer={dealerNames || (showDealer ? COPY.allDealers : String(data?.rows[0]?.dealerName ?? ''))}
        found={found}
        onClose={() => setDetail(null)}
      />
      <TopButton className="fits-table:hidden" />
    </main>
  );
}
