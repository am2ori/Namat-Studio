import { useCallback, useEffect, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { AppWorkspaceTab, PageViewMode } from '../types/pdf';
import type { ZoomMode } from '../services/viewPrefs';
import type { ZoomPoint } from './useKeepPlace';

const MIN_SCALE = 0.35;
const MAX_SCALE = 2.6;
const MAX_AUTO_FIT_SCALE = 1.35;
/**
 * In the two-page view of the computer each page is drawn at this share of the zoom, so the pair sits like an open book.
 * On phones and tablets the pair fills the width, as one page does.
 */
export const TWO_PAGE_SCALE_FACTOR = 0.78;

/*
 * On phones and tablets fit means that it fits: the automatic zoom goes as low as the pages need, however narrow the
 * window, and is rounded down so that no pixel hangs over. The computer keeps its smallest zoom.
 */
const onPhone = () => typeof __MOBILE__ === 'boolean' && __MOBILE__;
const LEAST_FIT = 0.05;

const fitted = (scale: number) =>
  Math.max(
    onPhone() ? LEAST_FIT : MIN_SCALE,
    Math.min(MAX_AUTO_FIT_SCALE, onPhone() ? Math.floor(scale * 100) / 100 : +scale.toFixed(2))
  );
const widthRoom = (room: number) => Math.max(onPhone() ? 1 : 260, room);

/** What "fit width" has to hold and in how much of the reading area. The gap of a pair does not grow with the zoom. */
function across(pageWidthPt: number, mode: PageViewMode, containerWidth: number, windowWidth: number) {
  const padding = windowWidth < 640 ? 20 : 52;
  const pair = mode === 'two-page';
  const gap = pair && onPhone() ? 16 : 0;
  const pages = pair ? pageWidthPt * 2 + (onPhone() ? 0 : 24) : pageWidthPt;
  return widthRoom(containerWidth - padding - gap) / Math.max(1, pages);
}

/**
 * The scale that makes a page (or a two-page spread) fill the width of the reading area, kept within sane
 * limits. Pure so it can be tested; `containerWidth` is the reading area, `windowWidth` the window.
 */
export function fitScaleForWidth(
  pageWidthPt: number,
  mode: PageViewMode,
  containerWidth: number,
  windowWidth: number
): number {
  return fitted(across(pageWidthPt, mode, containerWidth, windowWidth));
}

/**
 * The scale that shows a whole page (width and height) inside the reading area: the smaller of the "fit width"
 * scale and the scale that makes the page as tall as the area. Pure so it can be tested; `containerHeight` is the
 * height of the reading area. In the two-page view the pages are drawn smaller (see `TWO_PAGE_SCALE_FACTOR`),
 * which the height limit accounts for.
 */
export function fitScaleForPage(
  pageWidthPt: number,
  pageHeightPt: number,
  mode: PageViewMode,
  containerWidth: number,
  containerHeight: number,
  windowWidth: number
): number {
  const verticalPadding = windowWidth < 640 ? 36 : 52;
  const widthScale = across(pageWidthPt, mode, containerWidth, windowWidth);
  const heightFactor = mode === 'two-page' && !onPhone() ? TWO_PAGE_SCALE_FACTOR : 1;
  const heightScale =
    Math.max(200, containerHeight - verticalPadding) / (Math.max(1, pageHeightPt) * heightFactor);
  return fitted(Math.min(widthScale, heightScale));
}

/**
 * Computes the next zoom scale during a two-finger pinch gesture on touch devices,
 * clamped cleanly between MIN_SCALE and MAX_SCALE. Pure so it can be unit-tested.
 */
export function pinchScale(
  startScale: number,
  startDistance: number,
  currentDistance: number,
  lowest = MIN_SCALE,
  highest = MAX_SCALE
): number {
  if (startDistance <= 0 || currentDistance <= 0) return startScale;
  const next = startScale * (currentDistance / startDistance);
  return Math.max(lowest, Math.min(highest, +next.toFixed(2)));
}

/**
 * The width that most pages have: the median, the smaller of the two middle ones for an even count. In the continuous
 * view of phones and tablets the zoom goes by it.
 */
export function typicalWidth(widths: number[]): number | undefined {
  return [...widths].sort((a, b) => a - b)[Math.floor((widths.length - 1) / 2)];
}

/**
 * How much smaller than the zoom a page of the continuous view is drawn: a page wider than most fills the same width
 * as they do, so that nothing hangs over. Narrower pages keep their proportion. Only the drawing goes by it.
 */
export function wideShare(width: number | undefined, typical: number | undefined): number {
  return width && typical && width > typical ? typical / width : 1;
}

/**
 * The upper end of the zoom. In the continuous view of phones and tablets a page wider than most is drawn smaller, so
 * the end goes up by as much: that page then reaches the size that it reaches alone.
 */
export function highestScale(widths: number[] | null, layout: PageViewMode): number {
  const typical = layout === 'continuous' && widths ? typicalWidth(widths) : undefined;
  return typical ? MAX_SCALE / wideShare(Math.max(...widths!), typical) : MAX_SCALE;
}

/** The page width that a fit has to make room for, from the widths of all pages: half of it for a pair. */
export function widthToFit(widths: number[], layout: PageViewMode, page: number): number | undefined {
  if (layout === 'continuous') return typicalWidth(widths);
  if (layout === 'single') return widths[page - 1];
  const first = page % 2 === 0 ? page - 1 : page;
  const left = widths[first - 1];
  return left === undefined ? undefined : (left + (widths[first] ?? left)) / 2;
}

function touchDistance(t0: { clientX: number; clientY: number }, t1: { clientX: number; clientY: number }) {
  return Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
}

export interface ViewportDeps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  currentPage: number;
  pageViewMode: PageViewMode;
  showThumbnailsSidebar: boolean;
  activeTab: AppWorkspaceTab;
}

/**
 * Zoom: the page scale, the automatic "fit width" and "fit page" modes, two-finger pinch-to-zoom, and the size of
 * the current page.
 */
export function useViewport({
  pdfDoc,
  currentPage,
  pageViewMode,
  showThumbnailsSidebar,
  activeTab,
}: ViewportDeps) {
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const [basePageWidth, setBasePageWidth] = useState<number>(595.28);
  const [basePageHeight, setBasePageHeight] = useState<number>(841.89);
  const [scale, setScale] = useState<number>(1);
  const scaleRef = useRef<number>(1);
  scaleRef.current = scale;
  const [zoomMode, setZoomMode] = useState<ZoomMode>('width');
  const isAutoFit = zoomMode !== 'custom';
  /** What the next zoom is about; without it the upper edge of what is shown stays where it is. */
  const zoomAbout = useRef<ZoomPoint | null>(null);

  // Phones: pages need not all be as wide as the one that was measured, and the fit is for what is shown.
  const [allSizes, setAllSizes] = useState<{
    doc: pdfjsLib.PDFDocumentProxy;
    widths: number[];
    heights: number[];
  } | null>(null);
  useEffect(() => {
    if (!onPhone() || !pdfDoc) return;
    let active = true;
    void (async () => {
      const widths: number[] = [];
      const heights: number[] = [];
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        const page = await pdfDoc.getPage(n);
        if (!active) return;
        const size = page.getViewport({ scale: 1 });
        widths.push(size.width);
        heights.push(size.height);
      }
      setAllSizes({ doc: pdfDoc, widths, heights });
    })().catch(() => {}); // the document was closed meanwhile
    return () => {
      active = false;
    };
  }, [pdfDoc]);
  const sizes = allSizes && allSizes.doc === pdfDoc ? allSizes : null;
  const widths = sizes?.widths ?? null;
  const pageForFit = widths && pageViewMode !== 'continuous' ? currentPage : 1;

  const computeFitScaleForWidth = useCallback(
    (pageWidthPt: number, mode: PageViewMode = pageViewMode) =>
      fitScaleForWidth(
        (widths && widthToFit(widths, mode, pageForFit)) || pageWidthPt,
        mode,
        mainViewportRef.current?.clientWidth ?? window.innerWidth,
        window.innerWidth
      ),
    [pageViewMode, widths, pageForFit]
  );

  /** The scale for an automatic zoom mode (`width` or `page`) for a page of this size and this layout. */
  const computeFitScale = useCallback(
    (
      pageWidthPt: number,
      pageHeightPt: number,
      mode: ZoomMode = zoomMode,
      layout: PageViewMode = pageViewMode
    ) => {
      // "Fit page" with a measured page that is wider than most: the height of one that is not.
      const typical = layout === 'continuous' && widths ? typicalWidth(widths) : undefined;
      const usual = typical && pageWidthPt > typical ? sizes!.heights[widths!.indexOf(typical)] : undefined;
      return mode === 'page'
        ? fitScaleForPage(
            (widths && widthToFit(widths, layout, pageForFit)) || pageWidthPt,
            usual ?? pageHeightPt,
            layout,
            mainViewportRef.current?.clientWidth ?? window.innerWidth,
            mainViewportRef.current?.clientHeight ?? window.innerHeight,
            window.innerWidth
          )
        : computeFitScaleForWidth(pageWidthPt, layout);
    },
    [zoomMode, pageViewMode, computeFitScaleForWidth, widths, sizes, pageForFit]
  );

  // The smallest zoom by hand: never above what fits, and never above what is shown, so that zooming out cannot make
  // the page jump larger.
  const lowest = useRef<() => number>(() => MIN_SCALE);
  lowest.current = () =>
    onPhone()
      ? Math.min(MIN_SCALE, scaleRef.current, computeFitScaleForWidth(basePageWidth, pageViewMode))
      : MIN_SCALE;

  const highest = useRef(MAX_SCALE);
  highest.current = highestScale(widths, pageViewMode);
  // Page by page, no page is drawn smaller than the zoom: what was reached in the continuous view is too much there.
  useEffect(() => {
    if (widths && scaleRef.current > highest.current) setScale(highest.current);
  }, [widths, pageViewMode]);

  // While an automatic zoom ("fit width" / "fit page") is on, follow the window size and what is shown beside the page.
  useEffect(() => {
    const updateFit = () => {
      if (zoomMode === 'custom') return;
      const next = computeFitScale(basePageWidth, basePageHeight, zoomMode, pageViewMode);
      if (Math.abs(next - scaleRef.current) >= 0.01) setScale(next);
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    // "Fit page" also depends on the height, which changes when a bar above or below the page appears.
    const area = mainViewportRef.current;
    const observer =
      zoomMode === 'page' && area && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateFit)
        : null;
    if (area) observer?.observe(area);
    return () => {
      window.removeEventListener('resize', updateFit);
      observer?.disconnect();
    };
  }, [
    pdfDoc,
    zoomMode,
    basePageWidth,
    basePageHeight,
    showThumbnailsSidebar,
    activeTab,
    pageViewMode,
    computeFitScale,
  ]);

  // Measure the page width once per document in continuous scroll mode so scrolling never thrashes scale;
  // in single/two-page modes, follow the current page, or the pair that holds it.
  const pair = pageViewMode === 'two-page';
  const measurePageNumber =
    pageViewMode === 'continuous' ? 1 : pair ? currentPage - ((currentPage + 1) % 2) : currentPage;
  useEffect(() => {
    if (!pdfDoc) return;
    let active = true;
    const shown = [measurePageNumber];
    if (pair && measurePageNumber < pdfDoc.numPages) shown.push(measurePageNumber + 1);
    Promise.all(shown.map((n) => pdfDoc.getPage(n)))
      .then((pages) => {
        if (!active) return;
        const sizes = pages.map((page) => page.getViewport({ scale: 1 }));
        // A pair has to show both its widths and the higher of its two pages.
        const vp = {
          width: sizes.reduce((sum, size) => sum + size.width, 0) / sizes.length,
          height: Math.max(...sizes.map((size) => size.height)),
        };
        setBasePageWidth((prev) => (Math.abs(prev - vp.width) >= 0.5 ? vp.width : prev));
        setBasePageHeight((prev) => (Math.abs(prev - vp.height) >= 0.5 ? vp.height : prev));
        if (zoomMode !== 'custom') {
          const next = computeFitScale(vp.width, vp.height, zoomMode, pageViewMode);
          if (Math.abs(next - scaleRef.current) >= 0.01) setScale(next);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pdfDoc, measurePageNumber, pair, zoomMode, pageViewMode, computeFitScale]);

  // Native-feel two-finger pinch-to-zoom directly on the PDF reading area (re-renders vector PDF crisply
  // without zooming the app's toolbars or status bar).
  useEffect(() => {
    const el = mainViewportRef.current;
    if (!el || !pdfDoc) return;

    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let pinchLowest = MIN_SCALE;

    // A finger's events go to the element it came down on, even after that has left the page, and from there no further.
    // Drawing at the new size replaces the text under the fingers, so the elements themselves are listened to.
    const touched = new Set<EventTarget>();

    const onTouchStart = (e: TouchEvent) => {
      const target = e.target!;
      touched.add(target);
      target.addEventListener('touchmove', onTouchMove as EventListener, { passive: false });
      target.addEventListener('touchend', onTouchEnd as EventListener, { passive: true });
      target.addEventListener('touchcancel', onTouchEnd as EventListener, { passive: true });
      if (e.touches.length === 2) {
        pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
        pinchStartScale = scaleRef.current;
        pinchLowest = lowest.current();
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const curDist = touchDistance(e.touches[0], e.touches[1]);
        const next = pinchScale(pinchStartScale, pinchStartDist, curDist, pinchLowest, highest.current);
        const [a, b] = [e.touches[0], e.touches[1]];
        zoomAbout.current = {
          x: (a.clientX + b.clientX) / 2,
          y: (a.clientY + b.clientY) / 2,
          at: performance.now(),
        };
        setZoomMode('custom');
        setScale(next);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinchStartDist = 0;
      if (e.touches.length === 0) letGo();
    };

    const letGo = () => {
      for (const target of touched) {
        target.removeEventListener('touchmove', onTouchMove as EventListener);
        target.removeEventListener('touchend', onTouchEnd as EventListener);
        target.removeEventListener('touchcancel', onTouchEnd as EventListener);
      }
      touched.clear();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      letGo();
    };
  }, [pdfDoc, activeTab]);

  const zoomBy = useCallback((delta: number) => {
    setZoomMode('custom');
    const least = lowest.current();
    setScale((s) => Math.max(least, Math.min(highest.current, +(s + delta).toFixed(3))));
  }, []);

  const fitWidth = useCallback(() => {
    setZoomMode('width');
    setScale(computeFitScale(basePageWidth, basePageHeight, 'width', pageViewMode));
  }, [computeFitScale, basePageWidth, basePageHeight, pageViewMode]);

  const fitPage = useCallback(() => {
    setZoomMode('page');
    setScale(computeFitScale(basePageWidth, basePageHeight, 'page', pageViewMode));
  }, [computeFitScale, basePageWidth, basePageHeight, pageViewMode]);

  return {
    mainViewportRef,
    /** Phones and tablets: the width of every page, once they are all read. */
    pageWidths: widths,
    scale,
    setScale,
    zoomMode,
    setZoomMode,
    isAutoFit,
    setBasePageWidth,
    setBasePageHeight,
    computeFitScale,
    zoomBy,
    zoomAbout,
    fitWidth,
    fitPage,
  };
}
