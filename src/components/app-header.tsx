'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOutIcon } from 'lucide-react';
import { LOGIN, PAGE, TEXT_SIZE } from '@/components/copy';
import { LinkPending } from '@/components/link-pending';
import { NoticeBox } from '@/components/notice-box';
import { logout as requestLogout, myName } from '@/lib/session-api';
import { dealerLabel, hrefOf, parsePath, ROLES } from '@/lib/routes';
import { toggleTextSize } from '@/lib/text-size';
import { cn } from '@/lib/utils';

/** 머리줄 오른쪽의 도구. 휴대폰에서는 그림만, 넓은 화면에서는 글자도 보인다 */
const tool = 'flex h-11 w-9 items-center justify-center gap-1 rounded-lg text-body-sm whitespace-nowrap text-header-muted transition-colors duration-150 hover:text-header-foreground lg:w-auto lg:px-3';
const icon = 'size-4.5 shrink-0';

/** 휴대폰에서는 이름과 도구 세 개가 크게 들어가도록 그림만 보인다 */
export const Brand = ({ compact = false }) => (
  <span className="flex items-center gap-2 text-body-md font-bold whitespace-nowrap">
    {/* 파비콘(src/app/icon.svg)과 같은 그림 */}
    <svg aria-hidden="true" viewBox="0 0 32 32" className="size-6">
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <g fill="none" strokeWidth="4" strokeLinecap="round" className="stroke-primary-foreground">
        <circle cx="15.5" cy="15.5" r="7.5" />
        <path d="M18.5 18.5 25 25" />
      </g>
    </svg>
    <span className={cn(compact && 'sr-only sm:not-sr-only')}>역할별 정산</span>
  </span>
);

async function logout() {
  await requestLogout();
  // 화면에 남은 자료까지 비우도록 페이지를 새로 연다
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign('/login');
}

/** 딜러의 이름은 화면 코드에 없고 서버가 본인 것만 준다. 자리 오른쪽 끝이라 늦게 와도 다른 것이 밀리지 않는다 */
function DealerName({ dealerId }: { dealerId: string }) {
  const [name, setName] = useState('');
  useEffect(() => {
    const ctrl = new AbortController();
    myName(`dealer/${dealerId}`, ctrl.signal).then((found) => {
      if (!ctrl.signal.aborted) setName(found ? `${found} 님` : dealerLabel(dealerId));
    });
    return () => ctrl.abort();
  }, [dealerId]);
  return name;
}

/** 글자와 버튼을 함께 키운다. 켜졌는지는 html 의 표시로 알아서, 처음 그릴 때부터 그림과 이름이 맞다 */
const TextSizeButton = () => (
  <button type="button" onClick={toggleTextSize} className={tool}>
    {/* 다른 아이콘(lucide)과 같은 24칸·같은 굵기로 그린 「가+」「가−」 */}
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={icon}>
      <path d="M2 6h7.5c0 5-2 9-6.5 12M14 4v16M14 12h4M18.5 5H23" />
      <path d="M20.75 2.75v4.5" className="in-data-[text=large]:hidden" />
    </svg>
    <span className="sr-only lg:not-sr-only">
      <span className="in-data-[text=large]:hidden">{TEXT_SIZE.large}</span>
      <span className="hidden in-data-[text=large]:inline">{TEXT_SIZE.normal}</span>
    </span>
  </button>
);

/** 상단 네비게이션과 제목. 로그인한 사람의 화면만 있다. layout 에 있어 주소가 바뀌어도 다시 그려지지 않는다 */
export function AppHeader() {
  // 남의 주소는 proxy 가 내 주소로 돌려보내므로 주소의 역할이 곧 로그인한 역할이다
  const view = parsePath(usePathname().split('/').filter(Boolean));
  // 로그아웃한 뒤 「뒤로 가기」를 누르면 브라우저가 예전 화면을 통째로 되살릴 수 있다. 그때는 새로 받아 로그인부터 확인한다
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  if (!view) return null;
  const self = view.role === 'dealer' ? view.dealerId : '';

  return (
    <div data-role={view.role} className="contents">
      <header className="bg-header text-header-foreground">
        <div className="mx-auto flex w-full max-w-page flex-wrap items-center px-4 sm:h-14 sm:flex-nowrap lg:px-12">
          <Link href={hrefOf({ ...view, tab: 'dashboard' })} className="flex h-14 items-center rounded-md">
            <Brand compact />
          </Link>
          {/* 좁은 화면에서는 둘째 줄로 내려간다 */}
          <nav aria-label="메뉴" className="order-last -mx-4 flex h-11 w-screen border-t border-header-foreground/15 sm:order-none sm:mx-0 sm:ml-8 sm:h-full sm:w-auto sm:border-t-0">
            {(['dashboard', 'list'] as const).map((tab) => {
              const active = tab === (view.tab ?? 'list');
              return (
                <Link
                  key={tab}
                  href={hrefOf({ role: view.role, dealerId: view.dealerId, month: view.month, ...(tab === 'dashboard' ? { tab } : {}) })}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-full flex-1 items-center justify-center border-b-3 px-3 pt-0.5 text-body-sm whitespace-nowrap transition-colors duration-150 sm:flex-none',
                    active ? 'border-header-foreground font-semibold' : 'border-transparent text-header-muted hover:text-header-foreground',
                  )}
                >
                  {PAGE[tab].title}
                  <LinkPending />
                </Link>
              );
            })}
          </nav>
          <div className="-mr-2 ml-auto flex items-center">
            <p className="mr-1 text-body-sm font-semibold whitespace-nowrap sm:mr-2">{self ? <DealerName key={self} dealerId={self} /> : ROLES.find((r) => r.value === view.role)?.label}</p>
            <TextSizeButton />
            <NoticeBox key={`${view.role}${self}`} role={view.role} dealerId={self} />
            <button
              type="button"
              onClick={logout}
              aria-label={LOGIN.logout}
              className={tool}
            >
              <LogOutIcon aria-hidden="true" className={icon} />
              <span className="hidden lg:inline">{LOGIN.logout}</span>
            </button>
          </div>
        </div>
      </header>
      {/* 휴대폰에서는 고른 탭이 곧 제목이라 화면에는 보이지 않고 읽어 주기만 한다 */}
      <div className="mx-auto w-full max-w-page px-4 pt-4 max-sm:sr-only lg:px-12 lg:pt-6">
        <h1 className="text-heading-md font-bold whitespace-nowrap">{PAGE[view.tab ?? 'list'].title}</h1>
        <p className="text-body-sm whitespace-nowrap text-muted-foreground">{PAGE[view.tab ?? 'list'].desc[view.role]}</p>
      </div>
    </div>
  );
}
