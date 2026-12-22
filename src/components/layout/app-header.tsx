'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOutIcon } from 'lucide-react';
import { Brand } from '@/components/common/brand';
import { LinkPending } from '@/components/common/link-pending';
import { LOGIN, PAGE, roleLabel, TEXT_SIZE } from '@/components/copy';
import { NoticeBox } from '@/components/layout/notice-box';
import { ENTRY_PAGE, PRESCRIBER } from '@/components/prescription/copy';
import { headerButton } from '@/components/styles';
import { viewerOf } from '@/lib/api';
import { logout as requestLogout, myName } from '@/lib/session-api';
import { dealerLabel, hrefOf, parsePlace } from '@/lib/routes';
import { toggleTextSize } from '@/lib/text-size';
import { cn } from '@/lib/utils';

/** 휴대폰에서는 그림만, 넓은 화면에서는 글자도 보인다 */
const tool = cn(headerButton, 'gap-2 text-body-sm whitespace-nowrap lg:w-auto lg:px-3');
const icon = 'size-5 shrink-0';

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
    myName(viewerOf({ role: 'dealer', dealerId }), ctrl.signal).then((found) => {
      if (!ctrl.signal.aborted) setName(found ? `${found} 님` : dealerLabel(dealerId));
    });
    return () => ctrl.abort();
  }, [dealerId]);
  return name;
}

/** 글자와 버튼을 함께 키운다. 켜졌는지는 html 의 표시로 알아서, 처음 그릴 때부터 그림과 이름이 맞다 */
const TextSizeButton = () => (
  <button type="button" onClick={toggleTextSize} className={tool}>
    {/* 다른 아이콘(lucide)과 같은 24칸으로 그린(굵기는 globals.css) 「가+」「가−」 */}
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={icon}>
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
  const view = parsePlace(usePathname().split('/').filter(Boolean));
  // 로그아웃한 뒤 「뒤로 가기」를 누르면 브라우저가 예전 화면을 통째로 되살릴 수 있다. 그때는 새로 받아 로그인부터 확인한다
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => event.persisted && window.location.reload();
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  if (!view) return null;
  // 처방 담당은 정산을 보지 않는다. 화면이 하나라 탭이 없고, 정산 금액을 알리는 알림함도 없다
  const entry = view.role === 'prescriber';
  const page = entry ? ENTRY_PAGE : { title: PAGE[view.tab ?? 'list'].title, desc: PAGE[view.tab ?? 'list'].desc[view.role] };
  const self = view.role === 'dealer' ? view.dealerId : '';

  return (
    <div data-role={view.role} className="contents">
      <header className="bg-header text-header-foreground">
        <div className="mx-auto flex w-full max-w-page flex-wrap items-center px-4 sm:h-14 sm:flex-nowrap lg:px-12">
          <Link href={hrefOf(entry ? view : { ...view, tab: 'dashboard' })} className="flex h-14 items-center rounded-md">
            <Brand compact />
          </Link>
          {/* 좁은 화면에서는 둘째 줄로 내려간다 */}
          {!entry && <nav aria-label="메뉴" className="order-last -mx-4 flex h-11 w-screen border-t border-header-foreground/15 sm:order-none sm:mx-0 sm:ml-8 sm:h-full sm:w-auto sm:border-t-0">
            {(['dashboard', 'list', 'dealers'] as const).map((tab) => {
              if (tab === 'dealers' && self) return null;
              const active = tab === (view.tab ?? 'list');
              return (
                <Link
                  key={tab}
                  href={hrefOf({ role: view.role, dealerId: view.dealerId, month: view.month, ...(tab !== 'list' ? { tab } : {}) })}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-full flex-1 items-center justify-center border-b-3 px-3 pt-0.5 text-body-sm whitespace-nowrap transition-colors duration-150 sm:flex-none',
                    active ? 'border-header-foreground font-bold' : 'border-transparent text-header-muted hover:text-header-foreground',
                  )}
                >
                  {PAGE[tab].title}
                  <LinkPending />
                </Link>
              );
            })}
          </nav>}
          <div className="-mr-2 ml-auto flex items-center">
            <p className="mr-1 text-body-sm font-bold whitespace-nowrap sm:mr-2">{self ? <DealerName key={self} dealerId={self} /> : entry ? PRESCRIBER : roleLabel(view.role)}</p>
            <TextSizeButton />
            {!entry && <NoticeBox key={`${view.role}${self}`} role={view.role} dealerId={self} />}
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
        <h1 className="text-heading-md font-bold whitespace-nowrap">{page.title}</h1>
        <p className="text-body-sm whitespace-nowrap text-muted-foreground">{page.desc}</p>
      </div>
    </div>
  );
}
