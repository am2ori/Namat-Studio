import { useCallback, useEffect, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { AppWorkspaceTab, PageViewMode } from '../types/pdf';
import type { ZoomMode } from '../services/viewPrefs';
import type { ZoomPoint } from './useKeepPlace';

const MIN_SCALE = 0.35;
const MAX_SCALE = 2.6;
const MAX_AUTO_FIT_SCALE = 1.35;
/** In the two-page view each page is drawn at this share of the zoom, so the pair sits like an open book. */
export const TWO_PAGE_SCALE_FACTOR = 0.78;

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
  const horizontalPadding = windowWidth < 640 ? 20 : 52;
  const divisor = mode === 'two-page' ? pageWidthPt * 2 + 24 : pageWidthPt;
  const targetWidth = Math.max(260, containerWidth - horizontalPadding);
  const fitted = targetWidth / Math.max(1, divisor);
  return Math.max(MIN_SCALE, Math.min(MAX_AUTO_FIT_SCALE, +fitted.toFixed(2)));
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
  const horizontalPadding = windowWidth < 640 ? 20 : 52;
  const divisor = mode === 'two-page' ? pageWidthPt * 2 + 24 : pageWidthPt;
  const widthScale = Math.max(260, containerWidth - horizontalPadding) / Math.max(1, divisor);
  const heightFactor = mode === 'two-page' ? TWO_PAGE_SCALE_FACTOR : 1;
  const heightScale =
    Math.max(200, containerHeight - verticalPadding) / (Math.max(1, pageHeightPt) * heightFactor);
  const fitted = Math.min(widthScale, heightScale);
  return Math.max(MIN_SCALE, Math.min(MAX_AUTO_FIT_SCALE, +fitted.toFixed(2)));
}

/**
 * Computes the next zoom scale during a two-finger pinch gesture on touch devices,
 * clamped cleanly between MIN_SCALE and MAX_SCALE. Pure so it can be unit-tested.
 */
export function pinchScale(startScale: number, startDistance: number, currentDistance: number): number {
  if (startDistance <= 0 || currentDistance <= 0) return startScale;
  const next = startScale * (currentDistance / startDistance);
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, +next.toFixed(2)));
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

  const computeFitScaleForWidth = useCallback(
    (pageWidthPt: number, mode: PageViewMode = pageViewMode) =>
      fitScaleForWidth(
        pageWidthPt,
        mode,
        mainViewportRef.current?.clientWidth ?? window.innerWidth,
        window.innerWidth
      ),
    [pageViewMode]
  );

  /** The scale for an automatic zoom mode (`width` or `page`) for a page of this size and this layout. */
  const computeFitScale = useCallback(
    (
      pageWidthPt: number,
      pageHeightPt: number,
      mode: ZoomMode = zoomMode,
      layout: PageViewMode = pageViewMode
    ) =>
      mode === 'page'
        ? fitScaleForPage(
            pageWidthPt,
            pageHeightPt,
            layout,
            mainViewportRef.current?.clientWidth ?? window.innerWidth,
            mainViewportRef.current?.clientHeight ?? window.innerHeight,
            window.innerWidth
          )
        : computeFitScaleForWidth(pageWidthPt, layout),
    [zoomMode, pageViewMode, computeFitScaleForWidth]
  );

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
  // in single/two-page modes, follow the current page.
  const measurePageNumber = pageViewMode === 'continuous' ? 1 : currentPage;
  useEffect(() => {
    if (!pdfDoc) return;
    let active = true;
    pdfDoc
      .getPage(measurePageNumber)
      .then((page) => {
        if (!active) return;
        const vp = page.getViewport({ scale: 1 });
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
  }, [pdfDoc, measurePageNumber, zoomMode, pageViewMode, computeFitScale]);

  // Native-feel two-finger pinch-to-zoom directly on the PDF reading area (re-renders vector PDF crisply
  // without zooming the app's toolbars or status bar).
  useEffect(() => {
    const el = mainViewportRef.current;
    if (!el || !pdfDoc) return;

    let pinchStartDist = 0;
    let pinchStartScale = 1;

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
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const curDist = touchDistance(e.touches[0], e.touches[1]);
        const next = pinchScale(pinchStartScale, pinchStartDist, curDist);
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
    setScale((s) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, +(s + delta).toFixed(3))));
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
