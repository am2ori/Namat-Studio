import { useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { findInText } from '../services/searchText';
import type { TextOnPage } from '../services/searchMarks';

// Only needed once a document is open.
const loadPageText = () =>
  Promise.all([
    import('../services/pageText'),
    import('../services/searchMarks'),
    import('../services/textSelection'),
  ]);

interface PdfTextLayerProps {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  isNearViewport: boolean;
  /** True when the user can select text directly on the page (read/select mode, not drawing). */
  selectable: boolean;
  /** Current search query to highlight directly over matching text spans (Phase 4.2). */
  searchQuery?: string;
  /** True when this page holds the currently active search result. */
  isActiveSearchPage?: boolean;
  /** 0-based index of the active occurrence within this page when `isActiveSearchPage` is true. */
  activeOccurrenceOnPage?: number;
}

/**
 * Marks every place on the page where `query` stands. Uses the same page text as the search itself, so there is a mark for
 * every result, in the same order.
 */
function applySearchHighlights(
  container: HTMLElement,
  text: TextOnPage | null,
  query: string,
  isActivePage: boolean,
  activeOccurrenceOnPage: number
): void {
  container.querySelectorAll('mark').forEach((mark) => mark.remove());
  if (!text || !query.trim()) return;
  const marks = findInText(query, text.page.text).flatMap(({ start, end }, occurrence) =>
    text.boxesOf(start, end).map((box) => {
      const mark = document.createElement('mark');
      const isCurrent = isActivePage && occurrence === activeOccurrenceOnPage;
      mark.className = isCurrent ? 'namat-search-mark namat-search-mark-active' : 'namat-search-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.style.left = `${box.left * 100}%`;
      mark.style.top = `${box.top * 100}%`;
      mark.style.width = `${(box.right - box.left) * 100}%`;
      mark.style.height = `${(box.bottom - box.top) * 100}%`;
      return mark;
    })
  );
  container.prepend(...marks);
}

/**
 * Interactive PDF.js TextLayer (Phase 4.1) paired with live search highlighting (Phase 4.2).
 * Only mounted while the page is near the viewport so long documents remain light in memory.
 */
export function PdfTextLayer({
  pdfDoc,
  pageNumber,
  scale,
  isNearViewport,
  selectable,
  searchQuery = '',
  isActiveSearchPage = false,
  activeOccurrenceOnPage = 0,
}: PdfTextLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<TextOnPage | null>(null);
  const queryRef = useRef({ searchQuery, isActiveSearchPage, activeOccurrenceOnPage });
  queryRef.current = { searchQuery, isActiveSearchPage, activeOccurrenceOnPage };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!isNearViewport) {
      container.replaceChildren();
      return;
    }

    textRef.current = null;
    let cancelled = false;
    let textLayer: pdfjsLib.TextLayer | null = null;
    let releaseSelection = () => {};

    const render = async () => {
      try {
        const [page, [{ readPageText }, { boxesOf, boxOfItem }, { steadySelection }]] = await Promise.all([
          pdfDoc.getPage(pageNumber),
          loadPageText(),
        ]);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const textContent = await page.getTextContent({ disableNormalization: true });
        if (cancelled) return;
        container.replaceChildren();
        container.style.setProperty('--scale-factor', String(viewport.scale));

        textLayer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container,
          viewport,
        });
        await textLayer.render();
        if (cancelled) return;

        // PDF.js keeps the order of the file. In reading order a selection takes the words between its two ends.
        const items = textContent.items as TextItem[];
        const pageText = readPageText(items);
        const elements = textLayer.textDivs;
        container.replaceChildren(...pageText.order.map((index) => elements[index]));

        // The layer is set as if the page was not turned, and then turned as a whole (index.css).
        const flat = page.getViewport({ scale: 1, rotation: 0 });
        const text: TextOnPage = {
          page: pageText,
          items,
          elements,
          toPage: (x, y) => {
            const [px, py] = flat.convertToViewportPoint(x, y);
            return [px / flat.width, py / flat.height];
          },
          rotation: viewport.rotation,
          boxOf: (index) => boxOfItem(text, index),
          boxesOf: (start, end) => boxesOf(text, start, end),
        };
        textRef.current = text;
        releaseSelection = steadySelection(container, text);

        const q = queryRef.current;
        applySearchHighlights(container, text, q.searchQuery, q.isActiveSearchPage, q.activeOccurrenceOnPage);
      } catch {
        // Ignore cancelled text layer tasks when scrolling quickly or switching tabs.
      }
    };

    const timer = window.setTimeout(() => {
      if (!cancelled) void render();
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      releaseSelection();
      try {
        textLayer?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdfDoc, pageNumber, scale, isNearViewport]);

  // Re-apply search highlights immediately when the query or active match changes.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    applySearchHighlights(
      container,
      textRef.current,
      searchQuery,
      isActiveSearchPage,
      activeOccurrenceOnPage
    );
  }, [searchQuery, isActiveSearchPage, activeOccurrenceOnPage]);

  return (
    // A page out of sight keeps the layer of its last size until it is drawn again: none of it may stick out. The layer
    // of a turned page is laid out on its side, so it is cut here and not by a size of its own.
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <div
        ref={containerRef}
        data-testid="pdf-text-layer"
        className={`textLayer namat-text-layer absolute left-0 top-0 overflow-hidden ${
          selectable ? 'pointer-events-auto select-text' : 'pointer-events-none select-none'
        }`}
      />
    </div>
  );
}
