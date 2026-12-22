/** 스크롤은 한 번에 수십 번 알려 온다. 화면을 한 번 그릴 때 한 번만 run 을 부른다. frame 은 부르는 쪽이 들고 있어야 다음 알림이 같은 것인지 안다 */
export function oncePerFrame(frame: { current: number }, run: () => void) {
  frame.current ||= requestAnimationFrame(() => {
    frame.current = 0;
    run();
  });
}
