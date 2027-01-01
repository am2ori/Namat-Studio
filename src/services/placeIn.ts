/** Which line of which page is where in the reading area. */

/** The point of the window that a zoom is about: between the fingers, or under the mouse. */
export interface ZoomPoint {
  x: number;
  y: number;
  /** `performance.now()` of the gesture. */
  at: number;
}

/** A point of a page, and where in the reading area it is to be seen. Parts of the page: good at any size. */
export interface Place {
  page: number;
  /** Parts of the height and of the width of the page. */
  down: number;
  across: number;
  /** Pixels from the top and from the left edge of the reading area. */
  top: number;
  left: number;
  /** Nobody has scrolled since somebody asked for this page, or since the pages changed their size: the current page
   * stays what it was. */
  still: boolean;
  /** It is where the fingers or the mouse were at a zoom: good for that gesture, not for a later "fit width". */
  atPoint: boolean;
}

/** What is at the given point of the window, or else at the upper edge of the reading area, in the middle. */
export function placeIn(
  view: HTMLElement,
  pages: Iterable<[number, Element]>,
  point?: ZoomPoint
): Place | null {
  const box = view.getBoundingClientRect();
  const y = point ? point.y : box.top;
  const x = point ? point.x : box.left + view.clientWidth / 2;
  let best: { page: number; rect: DOMRect; away: number } | null = null;
  for (const [page, element] of pages) {
    const rect = element.getBoundingClientRect();
    const away = Math.max(rect.top - y, y - rect.bottom, 0);
    if (!best || away < best.away) best = { page, rect, away };
  }
  if (!best || !best.rect.width || !best.rect.height) return null;
  const { page, rect } = best;
  // Between two pages, and above the first one: from the edge of the page, because the gaps do not grow.
  const from = Math.min(Math.max(y, rect.top), rect.bottom);
  return {
    page,
    down: (from - rect.top) / rect.height,
    across: (x - rect.left) / rect.width,
    top: from - box.top,
    left: x - box.left,
    still: false,
    atPoint: Boolean(point),
  };
}

/** Kept by `useKeepPlace` for each reading area. */
export const settlers = new WeakMap<HTMLElement, () => void>();

/**
 * Puts the reading area where it belongs now, without waiting for the browser to tell of a scroll or of pages that
 * changed their size. To be called before the place is read from the screen.
 */
export const settlePlace = (view: HTMLElement) => settlers.get(view)?.();
