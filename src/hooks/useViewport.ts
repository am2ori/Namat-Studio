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

export interface ViewportDeps {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  currentPage: number;
  pageViewMode: PageViewMode;
  showThumbnailsSidebar: boolean;
  activeTab: AppWorkspaceTab;
}

/** Zoom: the page scale, automatic "fit width", and the width of the current page. */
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
      if (isAutoFit) setScale(computeFitScaleForWidth(basePageWidth, pageViewMode));
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    return () => window.removeEventListener('resize', updateFit);
  }, [isAutoFit, basePageWidth, showThumbnailsSidebar, activeTab, pageViewMode, computeFitScaleForWidth]);

  // The width of the page being read decides the fit.
  useEffect(() => {
    if (!pdfDoc) return;
    pdfDoc
      .getPage(currentPage)
      .then((page) => {
        const vp = page.getViewport({ scale: 1 });
        setBasePageWidth(vp.width);
        if (isAutoFit) setScale(computeFitScaleForWidth(vp.width, pageViewMode));
      })
      .catch(() => {});
  }, [pdfDoc, currentPage, isAutoFit, pageViewMode, computeFitScaleForWidth]);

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
