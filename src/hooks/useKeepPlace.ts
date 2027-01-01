import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
  type RefObject,
} from 'react';

/** The point of the window that a zoom is about: between the fingers, or under the mouse. */
export interface ZoomPoint {
  x: number;
  y: number;
  /** `performance.now()` of the gesture. */
  at: number;
}

/** A point of a page, and where in the reading area it is to be seen. */
interface Place {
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

/** A jump leaves this much above the page. */
const ABOVE_PAGE = 16;
/** A zoom that comes later than this is not the one that the point was for. */
const POINT_LASTS_MS = 500;

/**
 * Keeps what is being read where it is while the pages change their size. After a zoom, a turn of the device or a
 * panel that opens beside the page every page gets its new size on its own, one after the other, and the scroll
 * position is only a number of pixels: without this, page 150 of a long document becomes page 101.
 */
export function useKeepPlace(
  area: RefObject<HTMLElement | null> | undefined,
  pages: MutableRefObject<Map<number, HTMLElement>>,
  scale: number,
  zoomAbout?: MutableRefObject<ZoomPoint | null>
) {
  const column = useRef<HTMLDivElement | null>(null);
  const place = useRef<Place | null>(null);
  /** Where the area was scrolled to when it was looked at last, and how high its content was. */
  const seen = useRef({ top: 0, left: 0, height: 0 });

  const look = useCallback(() => {
    const view = area?.current;
    if (view)
      seen.current = {
        top: view.scrollTop,
        left: view.scrollLeft,
        height: column.current?.offsetHeight ?? 0,
      };
  }, [area]);

  /** Remembers the given point, or else what is at the upper edge, in the middle. */
  const remember = useCallback(
    (point?: ZoomPoint) => {
      const view = area?.current;
      if (!view) return;
      const box = view.getBoundingClientRect();
      const y = point ? point.y : box.top;
      const x = point ? point.x : box.left + view.clientWidth / 2;
      let best: { page: number; rect: DOMRect; away: number } | null = null;
      for (const [page, element] of pages.current) {
        const rect = element.getBoundingClientRect();
        const away = Math.max(rect.top - y, y - rect.bottom, 0);
        if (!best || away < best.away) best = { page, rect, away };
      }
      if (!best || !best.rect.width || !best.rect.height) return;
      const { page, rect } = best;
      // Between two pages, and above the first one: from the edge of the page, because the gaps do not grow.
      const from = Math.min(Math.max(y, rect.top), rect.bottom);
      place.current = {
        page,
        down: (from - rect.top) / rect.height,
        across: (x - rect.left) / rect.width,
        top: from - box.top,
        left: x - box.left,
        still: false,
        atPoint: Boolean(point),
      };
      look();
    },
    [area, pages, look]
  );

  const keep = useCallback(() => {
    const view = area?.current;
    const { page, down, across, top, left } = place.current ?? {};
    const element = page !== undefined && pages.current.get(page);
    if (!view || !element) return;
    const box = view.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const dy = rect.top + down! * rect.height - box.top - top!;
    const dx = rect.left + across! * rect.width - box.left - left!;
    if (Math.abs(dy) >= 0.5) view.scrollTop += dy;
    if (Math.abs(dx) >= 0.5) view.scrollLeft += dx;
    look();
  }, [area, pages, look]);

  /** Brings a page to the upper edge, and keeps it there until somebody scrolls. */
  const jumpTo = useCallback(
    (page: number) => {
      const view = area?.current;
      if (!view) return;
      if (page === 1) {
        // The start of the document, with all of the room above its first page.
        view.scrollTop = 0;
        remember();
        if (place.current) place.current.still = true;
        return;
      }
      const box = view.getBoundingClientRect();
      const rect = pages.current.get(page)?.getBoundingClientRect();
      if (!rect) return;
      const left = view.clientWidth / 2;
      const across = rect.width ? (box.left + left - rect.left) / rect.width : 0.5;
      place.current = { page, down: 0, across, top: ABOVE_PAGE, left, still: true, atPoint: false };
      keep();
    },
    [area, pages, keep, remember]
  );

  /** Unless it only answers what was done here, somebody scrolled: what is to be seen now is remembered. */
  const scrolled = useCallback(() => {
    const view = area?.current;
    if (!view) return;
    const { top, left, height } = seen.current;
    const [dy, dx] = [view.scrollTop - top, view.scrollLeft - left];
    if (place.current && Math.abs(dy) < 1 && Math.abs(dx) < 1) return;
    if (!place.current || column.current?.offsetHeight === height) {
      remember();
      return;
    }
    // Scrolled while pages were changing their size: the place moves on by as much. At the end of a document that
    // became shorter it was not a person who scrolled.
    const atEnd = view.scrollTop + view.clientHeight >= view.scrollHeight - 1;
    if (!(atEnd && dy < 0)) {
      place.current = {
        ...place.current,
        top: place.current.top - dy,
        left: place.current.left - dx,
        still: false,
      };
    }
    keep();
  }, [area, remember, keep]);

  useEffect(() => {
    const view = area?.current;
    view?.addEventListener('scroll', scrolled, { passive: true });
    return () => view?.removeEventListener('scroll', scrolled);
  }, [area, scrolled]);

  useEffect(() => {
    const element = column.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(() => {
      if (!place.current) return remember();
      place.current.still = true;
      keep();
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [keep, remember]);

  // The pages still have their old size here, so this is the moment to see what is under the fingers.
  useLayoutEffect(() => {
    const given = zoomAbout?.current;
    if (zoomAbout) zoomAbout.current = null;
    const point = given && performance.now() - given.at < POINT_LASTS_MS ? given : null;
    // A zoom that is about no point keeps what is at the upper edge. The place left by an earlier gesture may be one
    // that the smaller pages could not reach, at the start of the document, and would scroll away from the top.
    if (!point && place.current?.atPoint) remember();
    if (place.current) place.current.still = true;
    keep();
    if (!point) return;
    remember(point);
    if (place.current) place.current.still = true;
  }, [scale, zoomAbout, keep, remember]);

  /** Has nobody scrolled since somebody asked for a page, or since the pages changed their size? */
  const isStill = useCallback(() => place.current?.still ?? false, []);

  return { column, jumpTo, isStill };
}
