'use client';

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { oncePerFrame } from '@/lib/once-per-frame';

/** 목록은 하나로 이어지고, 왼쪽 번호는 그 안의 위치다. 번호를 누르면 그 줄로 가고, 스크롤하면 번호가 따라온다. box 는 스크롤하는 상자다 */
export function usePages(box: RefObject<HTMLDivElement | null>, count: number) {
  const [page, setPage] = useState(0);
  // 번호 하나가 가리키는 줄 수는 지금 한 번에 보이는 줄 수다. 다 보이면 번호가 필요 없다
  const [size, setSize] = useState(count);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      if (el.scrollHeight <= el.clientHeight + 1) return setSize(count);
      const heightOf = (part: string) => el.querySelector<HTMLElement>(part)?.offsetHeight ?? 0;
      const room = el.clientHeight - heightOf('thead') - heightOf('tfoot');
      setSize(Math.max(1, Math.floor(room / (heightOf('tbody') / count))));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [box, count]);
  const last = Math.ceil(count / size) - 1;
  const topOf = (at: number) => {
    const lines = box.current?.querySelectorAll<HTMLElement>('tbody tr');
    return (lines?.[at * size]?.offsetTop ?? 0) - (lines?.[0]?.offsetTop ?? 0);
  };
  const follow = () => {
    const el = box.current;
    if (!el) return;
    const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    let at = last;
    while (!atEnd && at > 0 && topOf(at) > el.scrollTop + 1) at--;
    setPage(Math.max(0, at));
  };
  // 줄의 위치를 재는 일은 화면을 한 번 그릴 때 한 번만 한다
  const frame = useRef(0);
  const onScroll = useEffectEvent(() => oncePerFrame(frame, follow));
  useEffect(() => {
    const el = box.current;
    const listen = () => onScroll();
    el?.addEventListener('scroll', listen, { passive: true });
    return () => el?.removeEventListener('scroll', listen);
  }, [box]);
  return {
    page: Math.min(page, last),
    size,
    last,
    goTo: (to: number) => box.current?.scrollTo({ top: topOf(to), behavior: 'smooth' }),
  };
}
