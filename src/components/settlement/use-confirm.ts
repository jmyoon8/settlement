'use client';

import { useEffect, useRef, useState } from 'react';
import { COPY } from '@/components/copy';
import { ApiError } from '@/lib/api';
import type { View } from '@/lib/routes';
import { confirmSettlement, requestSettlement, type Settlement } from '@/lib/settlement-api';
import { monthText } from '@/views/format';

/** 그 달을 새로 받는 까닭. 확정하려는 사이에 자료가 바뀌었거나(changed), 확정의 답이 끊겨 됐는지 모른다(lost) */
type After = 'changed' | 'lost' | undefined;

export type Stage =
  | { kind: 'loading' }
  /** busy 는 확정을 보냈고 결과를 아직 모르는 동안이다. 이때는 창을 닫지 못한다 */
  | { kind: 'ready' | 'busy'; data: Settlement; version: string; checked: boolean; note: string | undefined }
  | { kind: 'failed'; message: string; after: After }
  /** 이 달에 더 할 일이 없다. 확정됐거나 확정할 정산이 없다 */
  | { kind: 'over'; title: string; desc: string };

/** 한 달 확정의 순서. 목록에 조건이 걸려 있어도 늘 그 달 전체를 새로 받아, 거기에 적힌 금액과 판으로만 확정한다 */
export function useConfirm({ role, dealerId, month }: View, onChanged: () => void) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });
  // 창을 한 번 열 때마다 하나. 닫거나 떠나면 끊어, 늦게 온 답이 다음에 연 창이나 다른 달에 들어가지 않게 한다
  const asking = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      asking.current?.abort();
      setOpen(false);
    },
    [role, dealerId, month],
  );

  function over(copy: { title: string; desc: (month: string) => string }) {
    setStage({ kind: 'over', title: copy.title, desc: copy.desc(monthText(month)) });
    onChanged();
  }

  async function look(after?: After) {
    const signal = asking.current?.signal;
    try {
      const data = await requestSettlement({ role, dealerId, month }, signal);
      if (signal?.aborted) return;
      if (data.status === 'confirmed') over(after === 'lost' ? COPY.confirm.found : COPY.confirm.already);
      else if (!data.version) over(COPY.confirm.empty);
      else setStage({ kind: 'ready', data, version: data.version, checked: false, note: after && COPY.confirm[after] });
    } catch (error) {
      if (signal?.aborted) return;
      setStage({ kind: 'failed', message: after === 'lost' ? COPY.confirm.unsure : (error as Error).message || COPY.error, after });
    }
  }

  function show() {
    asking.current?.abort();
    asking.current = new AbortController();
    setOpen(true);
    setStage({ kind: 'loading' });
    void look();
  }

  function close() {
    if (stage.kind === 'busy') return;
    asking.current?.abort();
    setOpen(false);
    // 확정됐는지 모르는 채로 닫았다. 뒤의 목록이라도 지금 상태를 다시 받는다
    if (stage.kind === 'failed' && stage.after === 'lost') onChanged();
  }

  async function confirm() {
    if (stage.kind !== 'ready') return;
    setStage({ ...stage, kind: 'busy' });
    const signal = asking.current?.signal;
    try {
      await confirmSettlement({ role, dealerId, month }, stage.version);
      if (!signal?.aborted) over(COPY.confirm.done);
    } catch (error) {
      if (signal?.aborted) return;
      const code = error instanceof ApiError ? error.code : '';
      if (code === 'month_confirmed') return over(COPY.confirm.already);
      if (code === 'month_empty') return over(COPY.confirm.empty);
      // 바뀐 자료는 뒤의 목록에도 있다
      if (code === 'settlement_changed') onChanged();
      await look(code === 'settlement_changed' ? 'changed' : 'lost');
    }
  }

  function retry() {
    if (stage.kind !== 'failed') return;
    setStage({ kind: 'loading' });
    void look(stage.after);
  }

  const check = (checked: boolean) => stage.kind === 'ready' && setStage({ ...stage, checked });

  return { open, stage, show, close, confirm, retry, check };
}
