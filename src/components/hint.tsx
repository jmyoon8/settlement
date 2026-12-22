'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** 낱말 뜻을 알려 주는 툴팁. 밑줄 점선이 「설명이 있다」는 표시고, 키보드로 초점을 옮겨도 열린다 */
export function Hint({ text, className, onClick, children }: { text: string | undefined; className?: string; onClick?: () => void; children: ReactNode }) {
  if (!text)
    return onClick ? (
      <button type="button" onClick={onClick} className={cn('max-w-full truncate align-middle', className)}>
        {children}
      </button>
    ) : (
      children
    );
  return (
    <Tooltip>
      <TooltipTrigger
        {...(onClick && { onClick })}
        className={cn('max-w-full cursor-help truncate align-middle underline decoration-border-strong decoration-dotted underline-offset-4', className)}
      >
        {children}
        <span className="sr-only">. {text}</span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}

/** 폭보다 긴 글자는 「…」로 줄이고, 줄었을 때만 툴팁으로 다 보인다. 「상세 보기」에도 전체가 있다 */
export function Clip({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && !!ref.current && ref.current.scrollWidth > ref.current.clientWidth)}>
      <TooltipTrigger render={<span ref={ref} className="block truncate" />}>{text}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
