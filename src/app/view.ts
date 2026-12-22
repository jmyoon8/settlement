import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PAGE, roleLabel } from '@/components/copy';
import { ENTRY_PAGE, PRESCRIBER } from '@/components/prescription/copy';
import { hrefOf, parsePath, type EntryView } from '@/lib/routes';

/** 빌드가 화면을 미리 그려 볼 때 쓰는 달. 고를 수 있는 달과는 상관없다. 다른 달의 화면은 처음 열 때 만들어진다 */
export const SAMPLE_MONTH = '2026-11';

// 화면 파일이 함께 쓴다. 짧거나 예전 모양의 주소는 proxy 가 바로잡아 보내므로, 여기까지 온 다른 모양은 없는 주소다
const placeAt = (segments: string[]) => {
  const place = parsePath(segments);
  return place && hrefOf(place) === `/${segments.join('/')}` ? place : null;
};
const viewAt = (segments: string[]) => {
  const place = placeAt(segments);
  return place?.role === 'prescriber' ? null : place;
};

const MISSING = '없는 주소 | 역할별 정산';

export const openView = (...segments: string[]) => viewAt(segments) ?? notFound();

/** 처방 담당의 화면: /prescriber/2026-11 */
export function openEntry(month: string): EntryView {
  const place = placeAt(['prescriber', month]);
  return place?.role === 'prescriber' ? place : notFound();
}

export function titleAt(...segments: string[]): Metadata {
  const view = viewAt(segments);
  return { title: view ? `${roleLabel(view.role)} ${PAGE[view.tab ?? 'list'].title} ${view.month} | 역할별 정산` : MISSING };
}

export const entryTitle = (month: string): Metadata => ({ title: placeAt(['prescriber', month]) ? `${PRESCRIBER} ${ENTRY_PAGE.title} ${month} | 역할별 정산` : MISSING });
