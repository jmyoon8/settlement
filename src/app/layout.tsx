import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AppHeader } from '@/components/layout/app-header';
import { TEXT_SIZE_SCRIPT } from '@/lib/text-size';
// Pretendard 가 나눠 놓은 글꼴 조각 92개. 브라우저는 화면에 나온 글자가 든 조각만 받는다(한 파일이면 2MB 를 모두 받는다)
import './fonts/pretendardvariable-dynamic-subset.css';
import './globals.css';

export const metadata: Metadata = {
  title: '역할별 정산',
  description: 'CSO 월 정산',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // 글자 크기 표시(data-text)는 브라우저가 붙이므로 서버가 그린 것과 다를 수 있다
    <html lang="ko" suppressHydrationWarning className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_SCRIPT }} />
        <Suspense fallback={<div className="h-25 bg-header sm:h-14" />}>
          <AppHeader />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
