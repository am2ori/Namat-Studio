import * as pdfjsLib from 'pdfjs-dist';
import { resolvePageNumber } from './outline';

/** A link of the document: to a web or mail address, or to a page of the same document. */
export interface PageLink {
  /** Place on the page as it is shown, 0 to 1. */
  x: number;
  y: number;
  width: number;
  height: number;
  url?: string;
  page?: number;
}

/** A file can carry any address. Only these open, as in `src-tauri/src/links.rs`. */
const MAY_OPEN = /^(https?:|mailto:|tel:)/i;
/** Hostile files can carry any number of them. */
const MAX_LINKS = 500;

export async function loadPageLinks(doc: pdfjsLib.PDFDocumentProxy, pageNumber: number): Promise<PageLink[]> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const links: PageLink[] = [];
  for (const raw of await page.getAnnotations({ intent: 'display' })) {
    if (raw?.subtype !== 'Link' || !Array.isArray(raw.rect) || links.length >= MAX_LINKS) continue;
    const url = typeof raw.url === 'string' && MAY_OPEN.test(raw.url) ? raw.url : undefined;
    const target = url || !raw.dest ? null : await resolvePageNumber(doc, raw.dest);
    if (!url && !target) continue;
    const [left, top, right, bottom] = pdfjsLib.Util.normalizeRect(
      viewport.convertToViewportRectangle(raw.rect)
    );
    links.push({
      x: left / viewport.width,
      y: top / viewport.height,
      width: (right - left) / viewport.width,
      height: (bottom - top) / viewport.height,
      ...(url ? { url } : { page: target! }),
    });
  }
  return links;
}
