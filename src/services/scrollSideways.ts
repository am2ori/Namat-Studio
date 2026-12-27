import type { WheelEvent } from 'react';

/** For rows without a scroll bar: the wheel of the mouse, which only turns up and down, moves them sideways. */
export function scrollSideways(event: WheelEvent<HTMLElement>): void {
  if (event.ctrlKey || event.deltaX !== 0) return; // zoom, or a touchpad that does it by itself
  const row = event.currentTarget;
  row.scrollLeft += event.deltaY * (getComputedStyle(row).direction === 'rtl' ? -1 : 1);
}
