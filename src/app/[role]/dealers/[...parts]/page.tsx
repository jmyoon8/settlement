import { notFound } from 'next/navigation';
import { parseDealers, hrefOf } from '@/lib/routes';
import { Dealers } from '@/components/dealers';

export const instant = false;
export const metadata = { title: '딜러 | 역할별 정산' };

export default async function Page({ params }: PageProps<'/[role]/dealers/[...parts]'>) {
  const { role, parts } = await params;
  const view = parseDealers([role, 'dealers', ...parts]);
  if (!view) notFound();
  return <Dealers key={hrefOf(view)} view={view} />;
}
