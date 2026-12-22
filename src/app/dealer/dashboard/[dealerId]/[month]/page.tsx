import { DashboardScreen } from '@/components/dashboard/dashboard-screen';
import { DEALERS } from '@/lib/routes';
import { openView, SAMPLE_MONTH, titleAt } from '@/app/view';

// 딜러 본인의 대시보드: /dealer/dashboard/d-02/2026-11
// 주소 검사(404)는 응답을 보내기 전에 끝나야 상태 코드가 맞다. 그래서 Suspense 로 미루지 않는다
export const instant = false;

export const generateStaticParams = () => DEALERS.map((dealerId) => ({ dealerId, month: SAMPLE_MONTH }));

export async function generateMetadata({ params }: PageProps<'/dealer/dashboard/[dealerId]/[month]'>) {
  const { dealerId, month } = await params;
  return titleAt('dealer', 'dashboard', dealerId, month);
}

export default async function Page({ params }: PageProps<'/dealer/dashboard/[dealerId]/[month]'>) {
  const { dealerId, month } = await params;
  return <DashboardScreen key={`${dealerId}/${month}`} view={openView('dealer', 'dashboard', dealerId, month)} />;
}
