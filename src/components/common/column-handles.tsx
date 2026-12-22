'use client';

import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { COPY } from '@/components/copy';
import { cellPad, clamp, defaultWidths, fitWidths, readShares, saveShares, withPad, type Column } from '@/lib/column-width';

/** fit 은 그 칸에서 가장 긴 금액(굵기까지 그대로). 있으면 이 글자와 칸 이름이 다 들어가는 폭 아래로는 줄지 않는다 */
export type HandleColumn = Column & { label: string; fit?: ReactNode };

/** 숫자 칸의 덩어리 폭. 덩어리는 칸 가운데에 두고 숫자는 그 안에서 오른쪽에 맞추면 자릿수가 위아래로 선다. 줄마다 재지 않고 칸마다 한 번 잰다 */
const fitWidth = (key: string) => `var(--fit-${key})`;
/** 숫자는 칸 가운데에 둔 덩어리 안에서 오른쪽에 맞춘다. 가운데에 서면서도 자릿수와 「원」이 위아래로 맞는다 */
export const NumberBlock = ({ of, children }: { of: string; children: ReactNode }) => (
  <span style={{ width: fitWidth(of) }} className="inline-block text-right whitespace-nowrap">
    {children}
  </span>
);

/**
 * 화면 밖의 줄을 접고 그 높이를 표의 바깥 여백으로 대신한다. 너비가 바뀌면 브라우저가 모든 줄을 다시 놓기 때문에, 1,000줄을 그대로 두고 끌면 뚝뚝 끊긴다.
 * 여러 줄에 걸친 칸(rowSpan)이 있는 묶음은 통째로 접거나 통째로 둔다. 돌려준 함수를 부르면 되돌린다
 */
function foldOutside(table: HTMLTableElement, box: HTMLElement) {
  const rows = [...(table.tBodies[0]?.rows ?? [])];
  const first = rows[0]?.offsetTop ?? 0;
  const height = table.tBodies[0]?.offsetHeight ?? 0;
  const top = box.scrollTop;
  const folded: HTMLTableRowElement[] = [];
  let [above, below] = [0, 0];
  for (let i = 0; i < rows.length; ) {
    const span = Math.max(1, rows[i]?.cells[0]?.rowSpan ?? 1);
    const from = rows[i]?.offsetTop ?? 0;
    const to = rows[i + span]?.offsetTop ?? first + height;
    if (to < top) above += to - from;
    else if (from > top + box.clientHeight) below += to - from;
    if (to < top || from > top + box.clientHeight) folded.push(...rows.slice(i, i + span));
    i += span;
  }
  const show = (on: boolean) => {
    for (const row of folded) row.style.display = on ? '' : 'none';
    table.style.marginBlock = on ? '' : `${above}px ${below}px`;
    box.scrollTop = top;
  };
  show(false);
  return () => show(true);
}

/**
 * 표의 칸 너비를 정하고, 경계를 끌어 바꾸는 손잡이를 머리글 위에 얹는다. 경계를 옮기면 양옆 두 칸이 폭을 나눠 가져 표는 옆으로 밀리지 않는다.
 * 쓰는 법: relative 를 단 상자에 이것과 스크롤 상자를 나란히 넣는다. 표는 table-fixed 이고 colgroup 의 col 이 columns 와 차례가 같다. 마지막 칸은 단추 자리라 손잡이가 없다.
 *
 * 칸의 여백(--cell-pad), 스크롤바의 폭(--scrollbar), 숫자 덩어리의 폭(NumberBlock 이 쓴다)도 바깥 상자에 적어 준다.
 *
 * 너비는 React 상태가 아니라 화면에 바로 적는다. 상태로 두면 1,000줄 표가 끄는 동안 계속 다시 그려진다.
 * 손잡이가 표 밖에 있어서 머리글의 정렬 단추를 누르지 않고, 화면 낭독기가 칸 이름과 함께 읽지도 않는다
 */
export function ColumnHandles({ storageKey, columns }: { storageKey: string; columns: HandleColumn[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; from: number; widths: number[]; mins: number[]; unfold?: () => void } | null>(null);

  const parts = () => {
    const el = layer.current;
    const table = el?.parentElement?.querySelector('table');
    const box = table?.parentElement;
    return el && table && box ? { el, table, box, handles: [...el.querySelectorAll<HTMLElement>('[role="separator"]')] } : null;
  };

  /** 지금 창 폭과 글자 크기에서 칸마다의 최소, 기본, 지금 너비(px) */
  function sizes() {
    const at = parts();
    const total = at?.box.clientWidth ?? 0;
    // 카드로 보이는 폭에서는 표가 없다
    if (!at || !total) return null;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const pad = cellPad(columns, total, rem);
    const least = columns.map((c) => Math.max(c.min * rem, Math.ceil(at.el.querySelector(`[data-fit="${c.key}"]`)?.getBoundingClientRect().width ?? 0)));
    const mins = withPad(least, pad, rem);
    const base = fitWidths(defaultWidths(columns, total, rem), mins, total);
    const saved = readShares(storageKey, columns);
    return { pad, mins, base, saved: !!saved, widths: saved ? fitWidths(saved.map((n) => n * total), mins, total) : base, step: rem / 2 };
  }

  function paint(widths: number[], mins: number[], changed: boolean) {
    const at = parts();
    if (!at) return;
    const whole = widths.reduce((a, b) => a + b, 0);
    at.table.querySelectorAll('col').forEach((col, i) => (col.style.width = `${((widths[i] ?? 0) / whole) * 100}%`));
    const reset = at.el.querySelector<HTMLElement>('[data-reset]');
    if (reset) reset.hidden = !changed;
    let left = 0;
    at.handles.forEach((handle, i) => {
      const [now = 0, next = 0, min = 0, nextMin = 0] = [widths[i], widths[i + 1], mins[i], mins[i + 1]];
      left += now;
      // 반올림하지 않으면 선의 굵기가 자리마다 달라 보인다
      handle.style.left = `${Math.round((left / whole) * at.box.clientWidth)}px`;
      const value = { now, min, max: now + next - nextMin };
      for (const [name, px] of Object.entries(value)) handle.setAttribute(`aria-value${name}`, String(Math.round(px)));
    });
  }

  function refresh() {
    const at = parts();
    const size = sizes();
    if (!at || !size || drag.current) return;
    // 스크롤바가 생기면 그만큼 표가 좁다. 손잡이도 같은 폭에 놓고, 오른쪽 끝 글자는 스크롤바가 있든 없든 같은 자리에 선다
    at.el.style.width = `${at.box.clientWidth}px`;
    const set = (name: string, px: number) => at.el.parentElement?.style.setProperty(name, `${px}px`);
    set('--scrollbar', at.box.offsetWidth - at.box.clientWidth);
    set('--cell-pad', size.pad);
    at.el.querySelectorAll<HTMLElement>('[data-number]').forEach((el) => set(`--fit-${el.dataset.number}`, el.getBoundingClientRect().width));
    paint(size.widths, size.mins, size.saved);
  }

  // 자료, 창 폭, 글자 크기가 바뀌면 화면에 나타나기 전에 다시 맞춘다. 그래서 기본 너비가 잠깐 보였다 바뀌지 않는다
  useLayoutEffect(() => {
    const at = parts();
    refresh();
    if (!at) return;
    const watch = new ResizeObserver(refresh);
    watch.observe(at.box);
    at.el.querySelectorAll('[data-fit]').forEach((el) => watch.observe(el));
    // 머리글에 마우스를 올리면 경계선을 보인다. CSS 의 :has() 로 하면 스크롤로 번호가 바뀔 때마다 1,000줄의 스타일을 다시 셈해 0.1초씩 멈춘다
    const near = (e: Event) => at.el.toggleAttribute('data-near', e.type === 'pointerenter');
    const head = at.table.tHead;
    head?.addEventListener('pointerenter', near);
    head?.addEventListener('pointerleave', near);
    return () => {
      watch.disconnect();
      head?.removeEventListener('pointerenter', near);
      head?.removeEventListener('pointerleave', near);
    };
  });

  /** i 번째 칸을 to 로. 오른쪽 칸이 나머지를 갖는다 */
  function moved(widths: number[], mins: number[], i: number, to: number) {
    const pair = (widths[i] ?? 0) + (widths[i + 1] ?? 0);
    const now = clamp(to, mins[i] ?? 0, pair - (mins[i + 1] ?? 0));
    return widths.with(i, now).with(i + 1, pair - now);
  }

  function keep(widths: number[] | null) {
    const size = sizes();
    if (!size) return;
    // 모두 기본으로 돌아왔으면 남기지 않는다. 그래야 창 폭이 바뀔 때 기본 너비를 새로 맞춘다
    const changed = widths?.some((w, i) => Math.abs(w - (size.base[i] ?? 0)) >= 1) ? widths : null;
    saveShares(storageKey, columns, changed);
    paint(changed ?? size.base, size.mins, !!changed);
  }

  function resetOne(i: number) {
    const size = sizes();
    if (size) keep(moved(size.widths, size.mins, i, size.base[i] ?? 0));
  }

  function start(e: PointerEvent<HTMLElement>, i: number) {
    const size = sizes();
    if (!size || e.button !== 0) return;
    // 포인터를 붙잡아 두면 손잡이를 벗어나 놓아도 다른 단추가 눌리지 않는다
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, from: size.widths[i] ?? 0, widths: size.widths, mins: size.mins };
  }

  function move(e: PointerEvent<HTMLElement>, i: number) {
    const at = drag.current;
    const on = parts();
    if (!at || !on) return;
    at.unfold ??= foldOutside(on.table, on.box);
    at.widths = moved(at.widths, at.mins, i, at.from + e.clientX - at.x);
    paint(at.widths, at.mins, true);
  }

  function end() {
    const at = drag.current;
    drag.current = null;
    // 누르기만 하고 움직이지 않았으면 바꾼 것이 없다
    if (!at?.unfold) return;
    at.unfold();
    keep(at.widths);
  }

  function key(e: KeyboardEvent<HTMLElement>, i: number) {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!way && e.key !== 'Enter') return;
    e.preventDefault();
    if (!way) return resetOne(i);
    const size = sizes();
    if (size) keep(moved(size.widths, size.mins, i, (size.widths[i] ?? 0) + way * size.step));
  }

  return (
    <div ref={layer} role="group" aria-label={COPY.columns.label} className="group/handles pointer-events-none absolute top-0 left-0 z-20 h-10 w-full">
      {columns.slice(0, -2).map((c, i) => (
        <div
          key={c.key}
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={COPY.columns.name(c.label)}
          title={COPY.columns.hint}
          // 마우스로 잡을 때는 초점을 옮기지 않는다. 옮기면 놓은 뒤에도 초점 표시가 남는다
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => start(e, i)}
          onPointerMove={(e) => move(e, i)}
          onPointerUp={end}
          onPointerCancel={end}
          onDoubleClick={() => resetOne(i)}
          onKeyDown={(e) => key(e, i)}
          className="pointer-events-auto absolute inset-y-0 -ml-[6px] w-[13px] cursor-col-resize touch-none outline-none! select-none after:absolute after:inset-y-2 after:left-[6px] after:w-px group-hover/handles:after:bg-border-strong group-data-near/handles:after:bg-border-strong focus-visible:after:left-[5px] focus-visible:after:w-[3px] focus-visible:after:bg-primary! active:after:bg-primary!"
        />
      ))}
      <button
        type="button"
        data-reset
        hidden
        title={COPY.columns.resetHint}
        onClick={() => {
          keep(null);
          // 단추가 사라지므로 키보드 초점을 옆의 손잡이로 옮긴다
          parts()?.handles.at(-1)?.focus();
        }}
        className="pointer-events-auto absolute inset-y-1 right-[calc(1rem-var(--scrollbar,0px))] rounded-md px-2 text-body-xs font-medium whitespace-nowrap text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-primary"
      >
        {COPY.columns.reset}
      </button>
      {/* 금액이 다 들어가는 폭을 재는 자. 보이지 않고 읽지도 않는다 */}
      <div aria-hidden="true" className="invisible absolute h-0 overflow-hidden tabular-nums">
        {columns.map(
          (c) =>
            c.fit !== undefined && (
              <div key={c.key} data-fit={c.key} className="w-max whitespace-nowrap">
                <div className="text-body-xs font-bold">{c.label}</div>
                <div data-number={c.key} className="w-max text-body-sm">
                  {c.fit}
                </div>
              </div>
            ),
        )}
      </div>
    </div>
  );
}
