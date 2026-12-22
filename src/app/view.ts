import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PAGE } from '@/components/copy';
import { hrefOf, parsePath, ROLES } from '@/lib/routes';

// 화면 파일 네 개가 함께 쓴다. 짧거나 예전 모양의 주소는 proxy 가 바로잡아 보내므로, 여기까지 온 다른 모양은 없는 주소다
const viewAt = (segments: string[]) => {
  const view = parsePath(segments);
  return view && hrefOf(view) === `/${segments.join('/')}` ? view : null;
};

export const openView = (...segments: string[]) => viewAt(segments) ?? notFound();

export function titleAt(...segments: string[]): Metadata {
  const view = viewAt(segments);
  return { title: view ? `${ROLES.find((r) => r.value === view.role)?.label} ${PAGE[view.tab ?? 'list'].title} ${view.month} | 역할별 정산` : '없는 주소 | 역할별 정산' };
}
