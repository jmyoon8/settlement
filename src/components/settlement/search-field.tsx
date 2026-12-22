'use client';

import { useEffect, useState } from 'react';
import { SearchBox } from '@/components/common/search-box';
import { COPY } from '@/components/copy';
import type { View } from '@/lib/routes';
import type { Settlement } from '@/lib/settlement-api';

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
