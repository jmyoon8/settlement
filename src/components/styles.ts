// 두 곳 이상이 똑같이 쓰는 클래스 묶음. 한 곳에서만 쓰는 것은 그 부품에 둔다. 색과 크기의 원본은 globals.css 의 토큰이다

// 휴대폰에서는 카드가 화면 끝까지 찬다. 카드 안에 여백이 있어서 바깥 여백을 또 두면 금액 자리만 좁아진다
export const card = 'border-y bg-card sm:rounded-xl sm:border sm:shadow-card';
export const main = 'mx-auto flex w-full max-w-page flex-1 flex-col gap-4 pb-20 text-body-sm sm:px-4 sm:pt-4 lg:px-12 lg:py-6';

/** 주 버튼. 크기는 쓰는 곳이 정한다 */
export const primaryButton = 'rounded-lg bg-primary font-bold text-primary-foreground transition-colors duration-150 hover:bg-primary/90';
/** 주 버튼 옆의 보조 버튼(초기화) */
export const secondaryButton = 'h-control rounded-lg border border-input px-4 font-medium whitespace-nowrap transition-colors duration-150 hover:bg-accent';
/** 표 위의 보조 버튼(필터, 엑셀 내려받기). 테두리 색은 쓰는 곳이 정한다 */
export const toolbarButton = 'flex h-control-sm items-center rounded-md border px-3 text-body-xs font-medium whitespace-nowrap transition-colors duration-150 hover:bg-accent';
/** 그림만 있는 네모 단추 */
export const iconButton = 'flex size-control items-center justify-center rounded-md transition-colors duration-150 hover:bg-accent';
/** 머리줄 오른쪽의 도구 */
export const headerButton = 'flex h-11 w-9 items-center justify-center rounded-lg text-header-muted transition-colors duration-150 hover:text-header-foreground';
