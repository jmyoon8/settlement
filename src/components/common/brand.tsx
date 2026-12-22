import { cn } from '@/lib/utils';

/** 휴대폰에서는 이름과 도구 세 개가 크게 들어가도록 그림만 보인다 */
export const Brand = ({ compact = false }) => (
  <span className="flex items-center gap-2 text-body-md font-bold whitespace-nowrap">
    {/* 파비콘(src/app/icon.svg)과 같은 그림: 오른쪽을 맞춘 금액 두 줄과 합계의 두 줄 긋기 */}
    <svg aria-hidden="true" viewBox="0 0 32 32" className="size-6">
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path className="fill-primary-foreground" d="M16 6h10v4H16zM10 12h16v4H10zM6 20h20v2H6zM6 24h20v2H6z" />
    </svg>
    <span className={cn(compact && 'sr-only sm:not-sr-only')}>역할별 정산</span>
  </span>
);
