import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import { COPY } from '@/components/copy';
import { cn } from '@/lib/utils';

/** 표 바깥 왼쪽 여백의 세로 번호(여백은 use-settlement.tsx 의 main 과 app-header.tsx 가 함께 정한다). 목록은 하나로 이어져 있고, 번호는 그 안의 위치로 데려간다. size 는 번호 하나가 가리키는 줄 수다 */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  const last = Math.ceil(total / size) - 1;
  const button = 'flex size-control-sm items-center justify-center rounded-md text-body-xs tabular-nums transition-colors duration-150';
  const step = (to: number, label: string, Icon: typeof ChevronUpIcon) => {
    const off = to < 0 || to > last;
    return (
      // disabled 로 끄면 방금 누른 키보드 초점이 사라져서 aria-disabled 로 둔다
      <button type="button" aria-label={label} aria-disabled={off} onClick={() => !off && onPage(to)} className={cn(button, off ? 'cursor-default text-border-strong' : 'hover:bg-accent')}>
        <Icon aria-hidden="true" className="size-4" />
      </button>
    );
  };
  return (
    <nav aria-label={COPY.pager.label} className="absolute top-0 right-full mr-2 flex flex-col gap-1">
      {step(page - 1, COPY.pager.prev, ChevronUpIcon)}
      {Array.from({ length: last + 1 }, (_, i) => {
        const range = COPY.pager.range(i * size + 1, Math.min(total, (i + 1) * size));
        return (
          <button
            key={i}
            type="button"
            title={range}
            aria-label={`${COPY.pager.page(i + 1)}, ${range}`}
            aria-current={i === page ? 'true' : undefined}
            onClick={() => onPage(i)}
            className={cn(button, i === page ? 'bg-primary font-bold text-primary-foreground' : 'font-medium hover:bg-accent')}
          >
            {i + 1}
          </button>
        );
      })}
      {step(page + 1, COPY.pager.next, ChevronDownIcon)}
    </nav>
  );
}
