import { useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { normalizeArabicText } from '../services/pdfEngine';
import { steadySelection } from '../services/textSelection';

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
 * Highlights all Arabic-normalized, case-insensitive occurrences of `query` inside rendered text
 * layer spans without disturbing PDF.js positioning.
 */
function applySearchHighlights(
  container: HTMLElement,
  query: string,
  isActivePage: boolean,
  activeOccurrenceOnPage: number
): void {
  const spans = Array.from(container.querySelectorAll<HTMLSpanElement>('span[data-raw-text]'));
  const normQuery = normalizeArabicText((query || '').trim()).toLowerCase();
  let occurrenceCounter = 0;

  for (const span of spans) {
    const raw = span.dataset.rawText ?? '';
    if (!normQuery) {
      if (span.querySelector('mark')) span.textContent = raw;
      continue;
    }

    const normRaw = normalizeArabicText(raw).toLowerCase();
    if (!normRaw.includes(normQuery)) {
      if (span.querySelector('mark')) span.textContent = raw;
      continue;
    }

    // Build DOM fragments highlighting each occurrence safely (no innerHTML).
    const frag = document.createDocumentFragment();
    let cursor = 0;
    let searchFrom = 0;
    const lowerRaw = raw.toLowerCase();
    while (searchFrom <= normRaw.length - normQuery.length) {
      const idx =
        lowerRaw.length === normRaw.length
          ? normRaw.indexOf(normQuery, searchFrom)
          : lowerRaw.indexOf(query.trim().toLowerCase(), searchFrom);
      if (idx === -1) break;
      const end = Math.min(raw.length, idx + query.trim().length);
      if (idx > cursor) frag.appendChild(document.createTextNode(raw.slice(cursor, idx)));
      const mark = document.createElement('mark');
      const isCurrent = isActivePage && occurrenceCounter === activeOccurrenceOnPage;
      mark.className = isCurrent ? 'namat-search-mark namat-search-mark-active' : 'namat-search-mark';
      mark.textContent = raw.slice(idx, end);
      frag.appendChild(mark);
      occurrenceCounter++;
      cursor = end;
      searchFrom = Math.max(idx + 1, end);
    }
    if (cursor === 0) {
      // Normalized match differed in length from raw text (e.g. Arabic diacritics): mark entire span.
      const mark = document.createElement('mark');
      const isCurrent = isActivePage && occurrenceCounter === activeOccurrenceOnPage;
      mark.className = isCurrent ? 'namat-search-mark namat-search-mark-active' : 'namat-search-mark';
      mark.textContent = raw;
      frag.appendChild(mark);
      occurrenceCounter++;
    } else if (cursor < raw.length) {
      frag.appendChild(document.createTextNode(raw.slice(cursor)));
    }
    span.textContent = '';
    span.appendChild(frag);
  }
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
  const queryRef = useRef({ searchQuery, isActiveSearchPage, activeOccurrenceOnPage });
  queryRef.current = { searchQuery, isActiveSearchPage, activeOccurrenceOnPage };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!isNearViewport) {
      container.replaceChildren();
      return;
    }

    let cancelled = false;
    let textLayer: pdfjsLib.TextLayer | null = null;
    let releaseSelection = () => {};

    const render = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        container.replaceChildren();
        container.style.setProperty('--scale-factor', String(viewport.scale));

        textLayer = new pdfjsLib.TextLayer({
          textContentSource: page.streamTextContent(),
          container,
          viewport,
        });
        await textLayer.render();
        if (cancelled) return;

        // Cache original span text once so search updates are fast and lossless.
        container.querySelectorAll<HTMLSpanElement>('span').forEach((span) => {
          if (span.textContent) span.dataset.rawText = span.textContent;
        });

        releaseSelection = steadySelection(container);

        const q = queryRef.current;
        if (q.searchQuery.trim()) {
          applySearchHighlights(container, q.searchQuery, q.isActiveSearchPage, q.activeOccurrenceOnPage);
        }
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
    applySearchHighlights(container, searchQuery, isActiveSearchPage, activeOccurrenceOnPage);
  }, [searchQuery, isActiveSearchPage, activeOccurrenceOnPage]);

  return (
    <div
      ref={containerRef}
      data-testid="pdf-text-layer"
      className={`textLayer namat-text-layer absolute inset-0 overflow-hidden ${
        selectable ? 'pointer-events-auto select-text' : 'pointer-events-none select-none'
      }`}
    />
  );
}
