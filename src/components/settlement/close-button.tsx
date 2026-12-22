import { XIcon } from 'lucide-react';
import { iconButton } from '@/components/styles';
import { DialogClose } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/** 창의 닫기 단추 */
export const CloseButton = ({ className }: { className?: string }) => (
  <DialogClose aria-label="닫기" className={cn(iconButton, 'shrink-0', className)}>
    <XIcon aria-hidden="true" className="size-5" />
  </DialogClose>
);
