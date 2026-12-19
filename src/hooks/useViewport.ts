import { useCallback, useEffect, useRef, useState } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type { AppWorkspaceTab, PageViewMode } from '../types/pdf';

const MIN_SCALE = 0.35;
const MAX_SCALE = 2.6;
const MAX_AUTO_FIT_SCALE = 1.35;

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

/** Zoom: the page scale, automatic "fit width", two-finger pinch-to-zoom, and the width of the current page. */
export function useViewport({
  pdfDoc,
  currentPage,
  pageViewMode,
  showThumbnailsSidebar,
  activeTab,
}: ViewportDeps) {
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const [basePageWidth, setBasePageWidth] = useState<number>(595.28);
  const [scale, setScale] = useState<number>(1);
  const scaleRef = useRef<number>(1);
  scaleRef.current = scale;
  const [isAutoFit, setIsAutoFit] = useState<boolean>(true);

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

  // While "fit width" is on, follow the window size and what is shown beside the page.
  useEffect(() => {
    const updateFit = () => {
      if (!isAutoFit) return;
      const next = computeFitScaleForWidth(basePageWidth, pageViewMode);
      if (Math.abs(next - scaleRef.current) >= 0.01) setScale(next);
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    return () => window.removeEventListener('resize', updateFit);
  }, [isAutoFit, basePageWidth, showThumbnailsSidebar, activeTab, pageViewMode, computeFitScaleForWidth]);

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
        if (isAutoFit) {
          const next = computeFitScaleForWidth(vp.width, pageViewMode);
          if (Math.abs(next - scaleRef.current) >= 0.01) setScale(next);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pdfDoc, measurePageNumber, isAutoFit, pageViewMode, computeFitScaleForWidth]);

  // Native-feel two-finger pinch-to-zoom directly on the PDF reading area (re-renders vector PDF crisply
  // without zooming the app's toolbars or status bar).
  useEffect(() => {
    const el = mainViewportRef.current;
    if (!el || !pdfDoc) return;

    let pinchStartDist = 0;
    let pinchStartScale = 1;

    const onTouchStart = (e: TouchEvent) => {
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
        setIsAutoFit(false);
        setScale(next);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDist = 0;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [pdfDoc, activeTab]);

  const zoomBy = useCallback((delta: number) => {
    setIsAutoFit(false);
    setScale((s) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, +(s + delta).toFixed(2))));
  }, []);

  const fitWidth = useCallback(() => {
    setIsAutoFit(true);
    setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
  }, [computeFitScaleForWidth, basePageWidth, pageViewMode]);

  return {
    mainViewportRef,
    scale,
    setScale,
    isAutoFit,
    setIsAutoFit,
    basePageWidth,
    setBasePageWidth,
    computeFitScaleForWidth,
    zoomBy,
    fitWidth,
  };
}
