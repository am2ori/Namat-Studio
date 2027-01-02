/**
 * Where a new mark goes: whole inside the part of the page that is on the screen, at its middle. Where that part is
 * smaller than the mark, the mark starts where the part starts, so that its start is in view.
 */

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageOnScreen {
  pageNumber: number;
  page: Box;
}

/** Start of a mark of `size` on one axis, all normalised to the page. */
function start(pageStart: number, pageSize: number, viewStart: number, viewSize: number, size: number) {
  const from = Math.max(0, (viewStart - pageStart) / pageSize);
  const to = Math.min(1, (viewStart + viewSize - pageStart) / pageSize);
  const middle = to - from >= size ? (from + to - size) / 2 : from;
  return Math.min(Math.max(middle, 0), Math.max(0, 1 - size));
}

/** The page of `view` that has the most to show, or null when none is in it. */
export function pageInView(view: HTMLElement): PageOnScreen | null {
  const seen = view.getBoundingClientRect();
  let best: PageOnScreen | null = null;
  let most = 0;
  for (const element of view.querySelectorAll<HTMLElement>('[data-page-number]')) {
    const page = element.getBoundingClientRect();
    const width = Math.min(page.right, seen.right) - Math.max(page.left, seen.left);
    const height = Math.min(page.bottom, seen.bottom) - Math.max(page.top, seen.top);
    const area = Math.max(0, width) * Math.max(0, height);
    if (area > most) {
      most = area;
      best = { pageNumber: Number(element.dataset.pageNumber), page };
    }
  }
  return best;
}

export function placeInView(page: Box, view: Box, width: number, height: number): { x: number; y: number } {
  return {
    x: start(page.left, page.width, view.left, view.width, width),
    y: start(page.top, page.height, view.top, view.height, height),
  };
}

/** A box of the picture's own shape, about `width` of the page wide and never taller than `tallest` of it. */
export function boxOfShape(
  picture: { width: number; height: number },
  page: { width: number; height: number },
  width: number,
  tallest = 0.4
): { width: number; height: number } {
  // How high a box of this width is, as a part of the page's height.
  const perWidth = ((picture.height / picture.width) * page.width) / page.height;
  const fitted = Math.min(width, tallest / perWidth);
  return { width: fitted, height: fitted * perWidth };
}

/** How close two middles count as one place, and how far the newer mark then stands from it; parts of the page. */
const SAME_PLACE = 0.01;
const ASIDE = 0.03;

/** `value` kept from 0 to `most`, turned back at either end. */
function turnedBack(value: number, most: number): number {
  if (most <= 0) return 0;
  const along = value % (2 * most);
  return along > most ? 2 * most - along : along;
}

/**
 * Where a mark of `size` goes that should not lie middle on middle with one that is there (`others`, of the same page):
 * a little lower and to the side of `place`, again until free, and inside the page.
 */
export function clearOf(
  place: { x: number; y: number },
  size: { width: number; height: number },
  others: readonly { x: number; y: number; width: number; height: number }[]
): { x: number; y: number } {
  const taken = ({ x, y }: { x: number; y: number }) =>
    others.some(
      (other) =>
        Math.abs(other.x + other.width / 2 - (x + size.width / 2)) < SAME_PLACE &&
        Math.abs(other.y + other.height / 2 - (y + size.height / 2)) < SAME_PLACE
    );
  let free = place;
  for (let step = 1; step <= 60 && taken(free); step++) {
    free = {
      x: turnedBack(place.x + step * ASIDE, 1 - size.width),
      y: turnedBack(place.y + step * ASIDE, 1 - size.height),
    };
  }
  return free;
}
