/**
 * Which page a press meant. A change to the pages waits for the one before it, and that one may give every page another
 * number: what was pressed on page 3 must then be done to that page under its new number, or not at all when it is gone.
 * Otherwise a button that is pressed twice deletes a page that nobody chose.
 */
import type { DocSnapshot } from '../types/pdf';

type Edits = Pick<DocSnapshot, 'annotations' | 'formFields'>;
type Renumber = (page: number) => number | null;

const changes: { docId: string; renumber: Renumber }[] = [];

/** To be taken while the screen is drawn: the numbers on it are the ones after this many changes. */
export const pagesSeen = (): number => changes.length;

/** A step that moves the marks along with their pages; a mark put on a page tells where the page went. */
export function pagesMoved(docId: string, remap: (edits: Edits) => Edits): void {
  changes.push({
    docId,
    renumber: (page) => {
      const probe = { id: 'probe', pageNumber: page } as DocSnapshot['annotations'][number];
      return remap({ annotations: [probe], formFields: [] }).annotations[0]?.pageNumber ?? null;
    },
  });
}

/** An earlier or later version came back: the numbers seen before say nothing about it. */
export function pagesReplaced(docId: string): void {
  changes.push({ docId, renumber: () => null });
}

/** The number that the page seen as `page` has now; null when it is gone. */
export function pageNow(docId: string, page: number, seen: number): number | null {
  let now: number | null = page;
  for (const change of changes.slice(seen)) {
    if (now !== null && change.docId === docId) now = change.renumber(now);
  }
  return now;
}
