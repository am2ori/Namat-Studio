import type * as pdfjsLib from 'pdfjs-dist';

/** One entry of a PDF's own table of contents, with the page it points to (1-based) already resolved. */
export interface OutlineEntry {
  title: string;
  /** Null when the entry points outside the file or its target could not be resolved. */
  pageNumber: number | null;
  items: OutlineEntry[];
}

interface RawOutlineNode {
  title: string;
  dest: string | unknown[] | null;
  items?: RawOutlineNode[];
}

/** How deep and how wide an outline is followed. Hostile files can carry huge or cyclic trees. */
const MAX_DEPTH = 6;
const MAX_ENTRIES = 600;

export async function resolvePageNumber(
  doc: pdfjsLib.PDFDocumentProxy,
  dest: RawOutlineNode['dest']
): Promise<number | null> {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit) || explicit.length === 0) return null;
    const target = explicit[0];
    if (typeof target === 'number') return Number.isInteger(target) && target >= 0 ? target + 1 : null;
    if (target && typeof target === 'object') return (await doc.getPageIndex(target as never)) + 1;
  } catch {
    // A broken destination only loses that entry's jump, not the whole outline.
  }
  return null;
}

/** Reads the document's bookmarks. Returns an empty list when the file has none. */
export async function loadOutline(doc: pdfjsLib.PDFDocumentProxy): Promise<OutlineEntry[]> {
  let raw: RawOutlineNode[] | null = null;
  try {
    raw = (await doc.getOutline()) as RawOutlineNode[] | null;
  } catch {
    return [];
  }
  if (!raw?.length) return [];

  let budget = MAX_ENTRIES;
  const walk = async (nodes: RawOutlineNode[], depth: number): Promise<OutlineEntry[]> => {
    const result: OutlineEntry[] = [];
    for (const node of nodes) {
      if (budget <= 0) break;
      budget -= 1;
      result.push({
        title: String(node.title ?? '').trim() || '—',
        pageNumber: await resolvePageNumber(doc, node.dest),
        items: node.items?.length && depth < MAX_DEPTH ? await walk(node.items, depth + 1) : [],
      });
    }
    return result;
  };
  return walk(raw, 1);
}

/** The deepest entry whose page is at or before `page`, so the panel can highlight where the reader is. */
export function currentOutlineEntry(entries: OutlineEntry[], page: number): OutlineEntry | null {
  let best: OutlineEntry | null = null;
  const visit = (list: OutlineEntry[]) => {
    for (const entry of list) {
      if (entry.pageNumber !== null && entry.pageNumber <= page) best = entry;
      visit(entry.items);
    }
  };
  visit(entries);
  return best;
}
