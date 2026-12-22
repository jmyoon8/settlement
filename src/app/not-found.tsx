import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-heading-md font-bold">페이지를 찾을 수 없습니다</h1>
      <p className="text-body-sm text-muted-foreground">주소를 확인해 주십시오.</p>
      <Link href="/" className="flex h-control items-center rounded-lg bg-primary px-6 text-body-sm font-semibold text-primary-foreground">
        처음 화면으로
      </Link>
    </main>
  );
}
