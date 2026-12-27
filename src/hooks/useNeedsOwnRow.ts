import { useLayoutEffect, useState, type RefObject } from 'react';

const widthOfAll = (elements: Iterable<Element>, gap: number): number =>
  [...elements].reduce((sum, el) => sum + el.getBoundingClientRect().width + gap, -gap);

/**
 * True when the buttons in `group`, one side of which touches the other children of `bar`, do not fit beside them in
 * one row. It looks at the buttons themselves, so the answer is the same however they are laid out at the moment.
 */
export function useNeedsOwnRow(
  bar: RefObject<HTMLElement | null>,
  group: RefObject<HTMLElement | null>
): boolean {
  const [needsOwnRow, setNeedsOwnRow] = useState(false);
  useLayoutEffect(() => {
    const barElement = bar.current;
    const groupElement = group.current;
    if (!barElement || !groupElement) return;
    const measure = () => {
      const barStyle = getComputedStyle(barElement);
      const barGap = parseFloat(barStyle.columnGap) || 0;
      const room =
        barElement.clientWidth - parseFloat(barStyle.paddingLeft) - parseFloat(barStyle.paddingRight);
      const others = [...barElement.children].filter((el) => !el.contains(groupElement));
      const groupGap = parseFloat(getComputedStyle(groupElement).columnGap) || 0;
      const needed = widthOfAll(others, barGap) + barGap + widthOfAll(groupElement.children, groupGap);
      setNeedsOwnRow(needed > room);
    };
    measure();
    const observer = new ResizeObserver(measure); // the window, the language, the mode, fonts that load late
    observer.observe(barElement);
    observer.observe(groupElement);
    return () => observer.disconnect();
  }); // the buttons may be others after any change
  return needsOwnRow;
}
