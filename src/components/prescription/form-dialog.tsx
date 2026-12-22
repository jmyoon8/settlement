'use client';

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { FORM } from '@/components/prescription/copy';
import { primaryButton, secondaryButton } from '@/components/styles';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type Inside = {
  /** 저장하지 않은 내용이 있는지 알린다. useUnsaved 가 부른다 */
  onDirty: (dirty: boolean) => void;
  /** 묻지 않고 닫는다 */
  close: () => void;
  /** 닫을지 묻던 것을 거둔다. 묻는 사이에 저장이 끝나면 물을 것이 없다 */
  settle: () => void;
};
type Props = {
  open: boolean;
  onClose: () => void;
  /** 열릴 때 초점을 둘 칸의 ID */
  first: string;
  /** 닫은 뒤 초점을 둘 곳. 없으면 연 단추로 돌아간다 */
  finalFocus?: () => HTMLElement | null;
  className?: string;
  children: (inside: Inside) => ReactNode;
};

/** 처방을 적는 창의 틀. 저장하지 않은 내용이 있으면 닫기, Escape, 바깥 누르기, 브라우저 뒤로 가기 모두 묻고 닫는다 */
export function FormDialog({ open, onClose, first, finalFocus, className, children }: Props) {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  /** 창이 넣어 둔 방문 기록의 주소. 없으면 빈 글자다 */
  const entry = useRef('');

  function close() {
    setAsking(false);
    onClose();
  }

  // 창이 열리면 같은 주소의 방문 기록을 하나 넣는다. 뒤로 가면 화면 대신 그것이 먼저 빠져서 물을 틈이 생긴다
  function enter() {
    window.history.pushState(null, '', window.location.href);
    entry.current = window.location.href;
  }
  const onBack = useEffectEvent(() => {
    const here = window.location.href === entry.current;
    entry.current = '';
    // 방문 기록을 길게 눌러 다른 화면으로 건너뛰었다. 그 화면의 기록은 건드리지 않는다
    if (!here) return;
    if (!dirty) return close();
    enter();
    setAsking(true);
  });
  useEffect(() => {
    if (open && !entry.current) enter();
    // 다른 길로 닫았으면 넣어 둔 기록을 뺀다. 남겨 두면 뒤로 가기를 두 번 눌러야 한다
    if (!open && entry.current) {
      entry.current = '';
      window.history.back();
    }
    if (!open) return;
    const back = () => onBack();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && (dirty ? setAsking(true) : close())}>
      <DialogContent
        data-role="prescriber"
        showCloseButton={false}
        // 휴대폰에서는 자판이 창을 가리지 않게 칸을 누를 때 뜨게 한다
        initialFocus={() => (window.matchMedia?.('(pointer: coarse)').matches ? true : document.getElementById(first))}
        finalFocus={() => finalFocus?.() ?? true}
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 text-body-sm shadow-pop data-nested-dialog-open:after:absolute data-nested-dialog-open:after:inset-0 data-nested-dialog-open:after:bg-foreground/40',
          className,
        )}
      >
        {open && children({ onDirty: setDirty, close, settle: () => setAsking(false) })}
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent role="alertdialog" data-role="prescriber" showCloseButton={false} className="flex flex-col gap-4 p-6 text-body-sm shadow-pop ring-foreground/25 sm:max-w-sm">
            <div className="flex flex-col gap-1">
              <DialogTitle className="text-heading-sm font-bold">{FORM.leave.title}</DialogTitle>
              <DialogDescription className="text-body-sm">{FORM.leave.desc}</DialogDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setAsking(false)} className={cn(primaryButton, 'h-control flex-1 px-4 whitespace-nowrap')}>
                {FORM.leave.stay}
              </button>
              <button type="button" onClick={close} className={secondaryButton}>
                {FORM.leave.go}
              </button>
            </div>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}

/** 저장하지 않은 내용이 있는 동안 창과 브라우저 탭을 그냥 닫지 못하게 한다 */
export function useUnsaved(unsaved: boolean, onDirty: Inside['onDirty']) {
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    onDirty(true);
    window.addEventListener('beforeunload', ask);
    return () => {
      onDirty(false);
      window.removeEventListener('beforeunload', ask);
    };
  }, [onDirty, unsaved]);
}
