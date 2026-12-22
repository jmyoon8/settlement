import { SettlementScreen } from '@/components/settlement/settlement-screen';
import { COMPANY_ROLES, MONTHS } from '@/lib/routes';
import { openView, titleAt } from '@/app/view';

// 회사(대표, 정산 담당, 보기 전용)의 정산 내역: /owner/2026-11
// 주소 검사(404)는 응답을 보내기 전에 끝나야 상태 코드가 맞다. 그래서 Suspense 로 미루지 않는다
export const instant = false;

export const generateStaticParams = () => COMPANY_ROLES.flatMap((role) => MONTHS.map((month) => ({ role, month })));

export async function generateMetadata({ params }: PageProps<'/[role]/[month]'>) {
  const { role, month } = await params;
  return titleAt(role, month);
}

export default async function Page({ params }: PageProps<'/[role]/[month]'>) {
  const { role, month } = await params;
  return <SettlementScreen key={`${role}/${month}`} view={openView(role, month)} />;
}
