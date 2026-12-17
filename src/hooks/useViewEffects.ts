import { useEffect, useRef } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import { destroyPdfDocument } from '../services/pdfEngine';
import { setView, useActiveDoc, useDocStore } from '../state/documentStore';
import { useUiStore } from '../state/uiStore';
import { computeFitScale } from '../state/viewport';

/**
 * Keeps the page zoom fitted to the width of the page area while "auto fit" is on: when the window or
 * the layout changes (side bar, tab, view mode) and when another page (maybe another size) is shown.
 * These stay React effects because the width is measured after the screen has been laid out.
 */
export function useFitToWidth(): void {
  const isAutoFit = useDocStore((s) => s.isAutoFit);
  const basePageWidth = useDocStore((s) => s.basePageWidth);
  const pdfDoc = useDocStore((s) => s.pdfDoc);
  const currentPage = useActiveDoc('currentPage');
  const pageViewMode = useUiStore((s) => s.pageViewMode);
  const showThumbnailsSidebar = useUiStore((s) => s.showThumbnailsSidebar);
  const activeTab = useUiStore((s) => s.activeTab);

  useEffect(() => {
    const updateFit = () => {
      if (isAutoFit) setView.scale(computeFitScale(basePageWidth, pageViewMode));
    };
    updateFit();
    window.addEventListener('resize', updateFit);
    return () => window.removeEventListener('resize', updateFit);
    // the side bar and the tab change how wide the page area is
  }, [isAutoFit, basePageWidth, showThumbnailsSidebar, activeTab, pageViewMode]);

  useEffect(() => {
    if (!pdfDoc) return;
    pdfDoc
      .getPage(currentPage)
      .then((page) => {
        const vp = page.getViewport({ scale: 1 });
        setView.basePageWidth(vp.width);
        if (isAutoFit) setView.scale(computeFitScale(vp.width, pageViewMode));
      })
      .catch(() => {});
  }, [pdfDoc, currentPage, isAutoFit, pageViewMode]);
}

/**
 * Frees the previous PDF.js document whenever it is replaced (page edit, tab switch) or closed.
 * Every page component has already aborted its render by the time this effect runs, which is why
 * it is an effect and not a store subscription.
 */
export function useReleaseReplacedPdfDoc(): void {
  const pdfDoc = useDocStore((s) => s.pdfDoc);
  const previous = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  useEffect(() => {
    const old = previous.current;
    previous.current = pdfDoc;
    if (old && old !== pdfDoc) void destroyPdfDocument(old);
  }, [pdfDoc]);
}

/** The page box shows the page being read. */
export function useKeepPageInputInSync(): void {
  const currentPage = useActiveDoc('currentPage');
  useEffect(() => {
    setView.pageInputText(String(currentPage));
  }, [currentPage]);
}
