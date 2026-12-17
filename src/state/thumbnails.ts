import type * as pdfjsLib from 'pdfjs-dist';
import { extractAllPagesText, renderPageThumbnail } from '../services/pdfEngine';
import { ThumbnailQueue } from '../services/thumbnailQueue';
import { setView } from './documentStore';

// One document is prepared at a time. Every call to `populateThumbnailsAndText` starts a new "generation";
// work still running for an older one notices (`isStale`) and stops, so a slow render of the previous file
// can never write into the screen of the next.
let generation = 0;
let queue: ThumbnailQueue | null = null;

/**
 * Prepares lazy thumbnails and the incremental text index for a loaded PDF. Thumbnails are rendered only
 * when a list asks for them (`requestThumbnail`); the text index fills in page by page for search.
 */
export async function populateThumbnailsAndText(doc: pdfjsLib.PDFDocumentProxy): Promise<void> {
  const genId = ++generation;
  queue?.dispose();

  setView.thumbnails(new Array(doc.numPages).fill(''));
  setView.pagesTextMap(new Map());

  const created = new ThumbnailQueue(
    (pageNumber) => renderPageThumbnail(doc, pageNumber, 180),
    (pageNumber, dataUrl) => {
      if (generation !== genId) return;
      setView.thumbnails((prev) => {
        if (prev.length !== doc.numPages || prev[pageNumber - 1] === dataUrl) return prev;
        const next = prev.slice();
        next[pageNumber - 1] = dataUrl;
        return next;
      });
    }
  );
  queue = created;
  setView.thumbnailEpoch(genId);
  created.request(1); // the first page is always needed (recent files card)

  const isStale = () => generation !== genId;
  const textMap = await extractAllPagesText(doc, {
    shouldCancel: isStale,
    onProgress: (partial) => {
      if (!isStale()) setView.pagesTextMap(new Map(partial));
    },
  });
  if (!isStale()) setView.pagesTextMap(textMap);
}

export function requestThumbnail(pageNumber: number): void {
  queue?.request(pageNumber);
}

export function cancelThumbnail(pageNumber: number): void {
  queue?.cancel(pageNumber);
}

/** Stops everything for the current document (the last tab was closed). */
export function discardThumbnails(): void {
  generation++;
  queue?.dispose();
  queue = null;
}
