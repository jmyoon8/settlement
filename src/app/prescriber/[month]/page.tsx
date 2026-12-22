import { PrescriptionScreen } from '@/components/prescription/prescription-screen';
import { entryTitle, openEntry, SAMPLE_MONTH } from '@/app/view';

// 처방 담당의 처방 내역: /prescriber/2026-11
// 주소 검사(404)는 응답을 보내기 전에 끝나야 상태 코드가 맞다. 그래서 Suspense 로 미루지 않는다
export const instant = false;

export const generateStaticParams = () => [{ month: SAMPLE_MONTH }];

export async function generateMetadata({ params }: PageProps<'/prescriber/[month]'>) {
  return entryTitle((await params).month);
}

export default async function Page({ params }: PageProps<'/prescriber/[month]'>) {
  const { month } = await params;
  return <PrescriptionScreen key={month} view={openEntry(month)} />;
}
