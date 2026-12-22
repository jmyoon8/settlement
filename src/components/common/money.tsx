/** 금액에만 쓴다. 「원」은 숫자보다 작고 가늘게 두고, 읽히는 글자는 그대로다 */
export function Money({ text }: { text: string }) {
  if (!text.endsWith('원')) return text;
  return (
    <>
      {text.slice(0, -1)}
      <span className="ml-px text-[0.8em] font-normal">원</span>
    </>
  );
}
