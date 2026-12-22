'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { requestDealer, requestDealers, type DealerList, type DealerDetail } from '@/lib/dealers-api';
import { hrefOf, type DealersView } from '@/lib/routes';
import { MonthPicker } from './common/month-picker';
import { main } from './styles';
import { won } from '@/views/format';

export function Dealers({ view }: { view: DealersView }) {
  const [data, setData] = useState<DealerList | DealerDetail>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    const load = view.dealerId ? requestDealer : requestDealers;
    load(view, ctrl.signal).then(setData).catch(() => {
      if (!ctrl.signal.aborted) setFailed(true);
    });
    return () => ctrl.abort();
  }, [view]);

  const path = (dealerId: string) => hrefOf({ ...view, dealerId });
  const detail = data && 'dealer' in data ? data : undefined;
  const columns = detail?.measures ?? data?.columns.slice(1) ?? [];
  const rows = detail ? detail.trend.months : data && 'dealers' in data ? data.dealers : [];
  return (
    <main className={main} data-role={view.role} aria-busy={!data && !failed}>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        {view.dealerId && <Link className="underline" href={path('')}>← 딜러 목록</Link>}
        <MonthPicker view={view} />
      </div>
      {failed && <p role="alert">딜러 정보를 불러오지 못했습니다. <button className="underline" onClick={() => location.reload()}>다시 시도</button></p>}
      {data && <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-4 text-lg font-bold">{detail ? detail.dealer.dealerName + ' · 최근 자료가 있는 최대 6개월' : data.month + ' 딜러별 정산'}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-sm whitespace-nowrap tabular-nums">
            <thead className="bg-muted"><tr><th className="p-3 text-left">{detail ? '정산월' : '딜러'}</th>
              {columns.map(c => <th className="p-3" key={c.key}>{c.label}</th>)}
            </tr></thead>
            <tbody>{rows.map(row => <tr className="border-t" key={'month' in row ? row.month : row.dealerId}>
              <th className="p-3 text-left">{'month' in row ? row.month + (row.status === 'draft' ? ' · 미확정' : ' · 확정') :
                <Link className="text-primary underline underline-offset-4" href={path(row.dealerId)}>{row.dealerName}</Link>}</th>
              {columns.map(({ key }) => {
                const value = Reflect.get(row, key);
                return <td className="p-3" key={key}>{typeof value !== 'number' ? '—' : ['count', 'missed'].includes(key) ? value + '건' : won(value)}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>
        {detail?.contracts?.map(c => <p key={c.pharmaName} className="mt-3 border-t pt-3">{c.pharmaName}
          {c.receivedRateBp !== undefined && ' · 수령률 ' + c.receivedRateBp / 100 + '%'}
          {c.dealerRateBp !== undefined && ' · 지급률 ' + c.dealerRateBp / 100 + '%'}</p>)}
        {!!detail?.hospitals?.length && <p className="mt-4">거래처 · {detail.hospitals.join(', ')}</p>}
      </section>}
    </main>
  );
}
