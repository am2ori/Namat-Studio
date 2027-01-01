import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
  type RefObject,
} from 'react';
import { placeIn, settlers, type Place, type ZoomPoint } from '../services/placeIn';

export type { Place, ZoomPoint };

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
      const found = view && placeIn(view, pages.current, point);
      if (!found) return;
      place.current = found;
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

  /**
   * Brings a page to the upper edge, and keeps it there until somebody scrolls. `kept` is where a document was read when
   * it was left: that is brought back instead.
   */
  const jumpTo = useCallback(
    (page: number, kept?: Place) => {
      const view = area?.current;
      if (!view) return;
      if (kept) {
        place.current = { ...kept, still: true, atPoint: false };
        keep();
        return;
      }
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
    // Scrolled while pages were changing their size: the place moves on by as much. Where the content became smaller
    // the browser itself scrolls back to its new end, downwards or sideways: that was not a person.
    const atBottom = view.scrollTop + view.clientHeight >= view.scrollHeight - 1;
    // Right to left the position goes below zero.
    const atSide = Math.abs(view.scrollLeft) >= view.scrollWidth - view.clientWidth - 1;
    const down = atBottom && dy < 0 ? 0 : dy;
    const across = atSide && Math.abs(view.scrollLeft) < Math.abs(left) ? 0 : dx;
    if (Math.abs(down) >= 1 || Math.abs(across) >= 1) {
      place.current = {
        ...place.current,
        top: place.current.top - down,
        left: place.current.left - across,
        still: false,
      };
    }
    keep();
  }, [area, remember, keep]);

  useEffect(() => {
    const view = area?.current;
    if (!view) return;
    settlers.set(view, () => {
      scrolled();
      keep();
    });
    view.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      settlers.delete(view);
      view.removeEventListener('scroll', scrolled);
    };
  }, [area, scrolled, keep]);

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

  /**
   * Has nobody scrolled since somebody asked for a page, or since the pages changed their size? Two fingers that bring
   * other pages into view are as good as a scroll.
   */
  const isStill = useCallback(() => Boolean(place.current?.still && !place.current.atPoint), []);

  return { column, jumpTo, isStill };
}
