import type { ReactNode } from 'react';
import { CircleCheckIcon, ClockIcon } from 'lucide-react';
import { STATUS } from '@/components/copy';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** 색만으로 구분하지 않게 아이콘과 글자를 함께 쓴다 */
export function StatusBadge({ tone, icon: Icon, className, children }: { tone: 'success' | 'warning' | 'quiet'; icon: typeof ClockIcon; className?: string | undefined; children: ReactNode }) {
  return (
    <Badge
      className={cn(
        'h-6 gap-1 rounded-sm px-2 text-body-xs whitespace-nowrap [&>svg]:size-4!',
        { success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', quiet: 'bg-transparent font-normal text-muted-foreground' }[tone],
        className,
      )}
    >
      <Icon aria-hidden="true" />
      {children}
    </Badge>
  );
}

/** 그 달의 정산이 확정되었는지 */
export const ConfirmBadge = ({ status }: { status: keyof typeof STATUS }) => (
  <StatusBadge tone={status === 'confirmed' ? 'success' : 'warning'} icon={status === 'confirmed' ? CircleCheckIcon : ClockIcon}>
    {STATUS[status].badge}
  </StatusBadge>
);
