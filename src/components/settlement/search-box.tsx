'use client';

import { Autocomplete } from '@base-ui/react/autocomplete';
import { useEffect, useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { COPY } from '@/components/copy';
import type { Role, View } from '@/lib/routes';
import type { Settlement } from '@/lib/settlement-api';
import { suggest, type Name, type Suggestion } from '@/lib/suggest';

type FieldProps = { view: View; cols: string; q: string; options: Settlement['options'] | undefined; onSearch: (q: string) => void };

/** 정산 내역의 검색칸. 치는 중인 글자는 여기에만 두어, 한 글자마다 목록 전체를 다시 그리지 않는다. q 는 주소의 검색어다 */
export function SearchField({ view: { role, dealerId, month }, cols, q, options, onSearch }: FieldProps) {
  // null 이면 주소의 검색어를 보인다
  const [draft, setDraft] = useState<string | null>(null);

  // 뒤로 가거나 화면을 떠나면 치던 글자를 버리고 그때의 검색어를 보인다
  useEffect(() => {
    const drop = () => setDraft(null);
    window.addEventListener('popstate', drop);
    return () => {
      window.removeEventListener('popstate', drop);
      drop();
    };
  }, [role, dealerId, month]);

  const names = [
    ...(role === 'dealer' ? [] : (options?.dealers ?? []).map((d) => ({ label: d.name, kind: COPY.filter.dealer }))),
    ...(options?.pharmas ?? []).map((label) => ({ label, kind: COPY.filter.pharma })),
    ...(options?.hospitals ?? []).map((label) => ({ label, kind: COPY.search.hospital })),
  ];
  return (
    <SearchBox
      role={role}
      cols={cols}
      label={COPY.search.label[role]}
      value={draft ?? q}
      names={names}
      onType={setDraft}
      // 이름을 고르거나 다 지웠을 때만 찾는다. 치는 동안에는 요청하지 않는다
      onSearch={(name) => {
        setDraft(name);
        onSearch(name);
      }}
    />
  );
}

/** 이름 검색의 모양. 치는 동안에는 맞는 이름만 아래에 보이고, 누르거나 Enter 로 골라야 찾는다. 글자를 다 지우면 검색을 푼다 */
export function SearchBox({ role, cols, label, value, names, onType, onSearch }: { role: Role; cols: string; label: string; value: string; names: Name[]; onType: (typed: string | null) => void; onSearch: (q: string) => void }) {
  const items = suggest(value, names);
  return (
    // 맞는 이름은 suggest 가 이미 골랐다(첫소리와 덜 친 글자까지 본다)
    <Autocomplete.Root
      items={items}
      filter={null}
      autoHighlight
      openOnInputClick
      value={value}
      onValueChange={(typed, { reason }) => (reason === 'item-press' || !typed ? onSearch(typed) : onType(typed))}
      // 고르지 않고 다른 곳을 누르면 친 글자를 버린다. 남겨 두면 그 글자로 찾은 목록처럼 보인다
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === 'outside-press' || details.reason === 'focus-out' || details.reason === 'escape-key') onType(null);
        // 맞는 이름이 없을 때 Enter 를 누르면 「맞는 이름이 없습니다」를 그대로 보인다
        if (details.reason === 'none' && value.trim()) details.cancel();
      }}
      itemToStringValue={(item: Suggestion) => item.value}
    >
      <label className="relative min-w-0 flex-1 fits-table:max-w-64">
        <span className="sr-only">{label} 검색</span>
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Autocomplete.Input
          type="search"
          placeholder={label}
          maxLength={50}
          className="h-control-sm w-full truncate rounded-md border border-input bg-card pr-2 pl-9 text-body-xs placeholder:text-muted-foreground"
        />
      </label>
      {value.trim() && (
        <Autocomplete.Portal>
          <Autocomplete.Positioner sideOffset={4} align="start" className="z-50">
            <Autocomplete.Popup data-role={role} data-cols={cols} className="w-(--anchor-width) min-w-56 overflow-hidden rounded-lg border bg-popover text-body-sm text-popover-foreground shadow-pop">
              <Autocomplete.Empty className="px-4 py-3 text-muted-foreground empty:hidden">{COPY.search.none}</Autocomplete.Empty>
              <Autocomplete.List className="max-h-(--available-height) overflow-y-auto p-1 empty:p-0">
                {(item: Suggestion) => (
                  <Autocomplete.Item key={item.kind + item.label} value={item} className="flex min-h-control cursor-pointer items-center justify-between gap-3 rounded-sm px-3 data-highlighted:bg-accent">
                    <span className="truncate font-medium">{item.label}</span>
                    <span className="shrink-0 text-body-xs text-muted-foreground">{item.kind}</span>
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
