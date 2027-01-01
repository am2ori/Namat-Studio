/**
 * The second half of a double press. Many people press everything twice. When the first press closes a dialog, a sheet
 * or a menu, the second one would hit whatever lies below it: a tool, the page, another file. It goes nowhere instead:
 * the place that was pressed stays covered until the time of a double press is over.
 */
const TIME = __MOBILE__ ? 350 : 500; // between the two, as the systems count a double press
const REACH = 24;
const PRESS = [
  'pointerdown',
  'pointerup',
  'touchstart',
  'touchend',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
];
const CONTROL = 'button, a, input, label, [role^="menuitem"], [role="option"], [role="tab"]';

export function ignoreSecondPressOnWhatLiesBelow(): void {
  let first: { control: Element; until: number; x: number; y: number } | null = null;
  let isIgnored = false;
  const cover = document.createElement('div');
  cover.setAttribute('aria-hidden', 'true');

  /** Covers the place as soon as the pressed control is gone, and uncovers it in time. */
  const watch = () => {
    const isOver = !first || performance.now() >= first.until;
    if (isOver) return cover.remove();
    if (!first!.control.isConnected && !cover.isConnected) {
      cover.style.cssText = `position:fixed;z-index:2147483647;left:${first!.x - REACH}px;top:${first!.y - REACH}px;width:${2 * REACH}px;height:${2 * REACH}px`;
      document.body.append(cover);
    }
    setTimeout(watch, 16); // not with the frames: a page that is put away draws none
  };

  const onPress = (event: Event) => {
    if (event.type === 'pointerdown') {
      const { clientX: x, clientY: y, target } = event as PointerEvent;
      const now = performance.now();
      // A busy page handles both presses before it draws: then there was no time for the cover.
      isIgnored =
        target === cover ||
        (first !== null &&
          !first.control.isConnected &&
          now < first.until &&
          Math.hypot(x - first.x, y - first.y) < REACH);
      if (!isIgnored) {
        const control = target instanceof Element ? target.closest(CONTROL) : null;
        first = control && { control, until: now + TIME, x, y };
        cover.remove();
      }
    }
    if (event.type === 'click' && !isIgnored) setTimeout(watch); // after what the click does
    // A click without a press comes from the keyboard, a screen reader or the program itself.
    if (!isIgnored || (event.type === 'click' && (event as MouseEvent).detail === 0)) return;
    event.stopImmediatePropagation();
    if (event.cancelable && /^(mousedown|click)$/.test(event.type)) event.preventDefault();
  };
  for (const type of PRESS) {
    window.addEventListener(type, onPress, { capture: true, passive: type.startsWith('touch') });
  }
}
