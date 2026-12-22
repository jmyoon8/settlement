import { SettlementScreen } from '@/components/settlement/settlement-screen';
import { DEALERS } from '@/lib/routes';
import { openView, SAMPLE_MONTH, titleAt } from '@/app/view';

// 딜러 본인의 정산 내역: /dealer/d-02/2026-11
// 주소 검사(404)는 응답을 보내기 전에 끝나야 상태 코드가 맞다. 그래서 Suspense 로 미루지 않는다
export const instant = false;

export const generateStaticParams = () => DEALERS.map((dealerId) => ({ dealerId, month: SAMPLE_MONTH }));

export async function generateMetadata({ params }: PageProps<'/dealer/[dealerId]/[month]'>) {
  const { dealerId, month } = await params;
  return titleAt('dealer', dealerId, month);
}

export default async function Page({ params }: PageProps<'/dealer/[dealerId]/[month]'>) {
  const { dealerId, month } = await params;
  return <SettlementScreen key={`${dealerId}/${month}`} view={openView('dealer', dealerId, month)} />;
}
