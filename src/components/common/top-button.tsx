'use client';

import { useSyncExternalStore } from 'react';
import { ArrowUpIcon } from 'lucide-react';
import { COPY } from '@/components/copy';
import { oncePerFrame } from '@/lib/once-per-frame';
import { cn } from '@/lib/utils';

const onScroll = (notify: () => void) => {
  const frame = { current: 0 };
  const once = () => oncePerFrame(frame, notify);
  window.addEventListener('scroll', once, { passive: true });
  return () => {
    cancelAnimationFrame(frame.current);
    window.removeEventListener('scroll', once);
  };
};
const isFar = () => window.scrollY > window.innerHeight;

/**
 * 휴대폰의 긴 목록에서 달·합계·필터가 있는 맨 위로 간다. 한 화면 넘게 내려갔을 때만 나타난다.
 * 카드의 금액은 오른쪽, 이름은 왼쪽에 있어서 가리지 않게 가운데에 띄운다. 맨 아래 여백은 쓰는 쪽(main)이 둔다
 */
export function TopButton({ className }: { className?: string }) {
  const far = useSyncExternalStore(onScroll, isFar, () => false);
  return (
    <button
      type="button"
      aria-label={COPY.top}
      onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
      className={cn(
        'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-20 flex size-11 -translate-x-1/2 items-center justify-center rounded-full border bg-card text-primary shadow-pop transition-opacity duration-150',
        !far && 'invisible opacity-0',
        className,
      )}
    >
      <ArrowUpIcon aria-hidden="true" className="size-5" />
    </button>
  );
}
