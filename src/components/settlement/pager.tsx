import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import type { RefObject } from 'react';
import { COPY } from '@/components/copy';
import { usePages } from '@/components/settlement/use-pages';
import { cn } from '@/lib/utils';

/** 한 번에 보이는 번호의 수. 표가 가장 낮을 때(24rem)도 화살표 둘과 함께 들어간다 */
const SLOTS = 7;

/** 보일 번호. 많으면 처음과 끝, 지금 둘레만 두고 건너뛴 곳은 null 이다. 자리 수가 늘 같아 번호를 눌러도 단추가 밀리지 않는다 */
function shown(page: number, last: number): (number | null)[] {
  const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  if (last < SLOTS) return run(0, last);
  if (page < 4) return [...run(0, 4), null, last];
  if (page > last - 4) return [0, null, ...run(last - 4, last)];
  return [0, null, ...run(page - 1, page + 1), null, last];
}

/** 지금 번호는 표가 아니라 여기에 둔다. 표에 두면 스크롤로 번호가 바뀔 때마다 모든 줄이 다시 그려진다 */
export function ListPager({ box, count }: { box: RefObject<HTMLDivElement | null>; count: number }) {
  const { page, size, last, goTo } = usePages(box, count);
  return last > 0 && <Pager page={page} size={size} total={count} onPage={goTo} />;
}

/** 표 바깥 왼쪽 여백의 세로 번호(여백은 styles.ts 의 main 과 app-header.tsx 가 함께 정한다). 목록은 하나로 이어져 있고, 번호는 그 안의 위치로 데려간다. size 는 번호 하나가 가리키는 줄 수다 */
export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (page: number) => void }) {
  const last = Math.ceil(total / size) - 1;
  const button = 'flex size-control-sm items-center justify-center rounded-md text-body-xs tabular-nums transition-colors duration-150';
  const step = (to: number, label: string, Icon: typeof ChevronUpIcon) => {
    const off = to < 0 || to > last;
    return (
      // disabled 로 끄면 방금 누른 키보드 초점이 사라져서 aria-disabled 로 둔다
      <button type="button" aria-label={label} aria-disabled={off} onClick={() => !off && onPage(to)} className={cn(button, off ? 'cursor-default text-border-strong' : 'hover:bg-accent')}>
        <Icon aria-hidden="true" className="size-5" />
      </button>
    );
  };
  return (
    <nav aria-label={COPY.pager.label} className="absolute top-0 right-full mr-2 flex flex-col gap-1">
      {step(page - 1, COPY.pager.prev, ChevronUpIcon)}
      {shown(page, last).map((i, at) => {
        if (i === null)
          return (
            <span key={`gap-${at}`} aria-hidden="true" className={cn(button, 'text-muted-foreground')}>
              …
            </span>
          );
        const range = COPY.pager.range(i * size + 1, Math.min(total, (i + 1) * size));
        return (
          <button
            key={i}
            type="button"
            title={range}
            aria-label={`${COPY.pager.page(i + 1)}, ${range}`}
            aria-current={i === page ? 'true' : undefined}
            onClick={() => onPage(i)}
            className={cn(button, i === page ? 'bg-accent font-bold text-primary' : 'font-medium hover:bg-accent')}
          >
            {i + 1}
          </button>
        );
      })}
      {step(page + 1, COPY.pager.next, ChevronDownIcon)}
    </nav>
  );
}
