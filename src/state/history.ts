/**
 * Undo / redo history for one document.
 *
 * It is a plain, immutable data structure (no React): every function returns a new `History`, so
 * it can live in React state and be unit-tested without a browser.
 *
 * What goes in it: snapshots of the state *before* a change (annotations, form fields, and the PDF
 * bytes when a page operation replaced them). Snapshots share references with the live state (they are
 * never copied), so an annotation-only entry costs a few pointers and a page operation costs only the
 * previous bytes array. A byte budget keeps long sessions on big files from piling up old PDFs. The document on the
 * screen does not count: it is in memory anyway, and a file larger than the budget would have no undo at all.
 */
import { versionOf, type PdfContent } from '../services/pdfContent';

export interface History<S> {
  /** States before each change, oldest first. Undo pops from the end. */
  past: S[];
  /** States that were undone, nearest first. Redo pops from the end. */
  future: S[];
  /** Key and time of the last recorded change, used to merge rapid changes (typing, dragging). */
  lastKey: string | null;
  lastAt: number;
}

export interface HistoryLimits<S> {
  /** Most entries kept (oldest dropped first). */
  maxEntries: number;
  /** Largest total size of the distinct PDF byte arrays the history may hold besides the document on the screen. */
  maxBytes: number;
  /** Bytes a snapshot holds on to (null when it holds none of its own). */
  bytesOf?: (state: S) => PdfContent | null;
  /** Changes with the same key closer together than this are merged into one entry. */
  coalesceMs: number;
}

export const DEFAULT_HISTORY_LIMITS = {
  maxEntries: 60,
  maxBytes: 200 * 1024 * 1024,
  coalesceMs: 900,
} as const;

export function emptyHistory<S>(): History<S> {
  return { past: [], future: [], lastKey: null, lastAt: 0 };
}

export const canUndo = (h: History<unknown>): boolean => h.past.length > 0;
export const canRedo = (h: History<unknown>): boolean => h.future.length > 0;

function totalBytes<S>(entries: S[], onScreen: S, bytesOf?: (state: S) => PdfContent | null): number {
  if (!bytesOf) return 0;
  // By version, not by object: a parked one and the array read back from it are the same bytes.
  const version = (bytes: PdfContent | null) => bytes && versionOf(bytes);
  const seen = new Set<number | null>([version(bytesOf(onScreen))]);
  let total = 0;
  for (const entry of entries) {
    const bytes = bytesOf(entry);
    // A copy that the native side keeps takes nothing from the page.
    if (bytes && !('url' in bytes) && !seen.has(version(bytes))) {
      seen.add(version(bytes));
      total += bytes.byteLength;
    }
  }
  return total;
}

/** Drops the oldest entries until the history fits the limits. The newest is the document as it is on the screen now. */
function trim<S>(h: History<S>, limits: Partial<HistoryLimits<S>>): History<S> {
  const maxEntries = limits.maxEntries ?? DEFAULT_HISTORY_LIMITS.maxEntries;
  const maxBytes = limits.maxBytes ?? DEFAULT_HISTORY_LIMITS.maxBytes;
  let past = h.past;
  if (past.length > maxEntries) past = past.slice(past.length - maxEntries);
  while (
    past.length > 1 &&
    totalBytes([...past, ...h.future], past[past.length - 1], limits.bytesOf) > maxBytes
  ) {
    past = past.slice(1);
  }
  const future = h.future.length > maxEntries ? h.future.slice(h.future.length - maxEntries) : h.future;
  return past === h.past && future === h.future ? h : { ...h, past, future };
}

/**
 * Records that the document is about to change away from `before`.
 * With a `key`, a change that follows another one with the same key within `coalesceMs` is merged
 * into it (the entry already stored holds the state before the whole burst).
 */
export function recordChange<S>(
  h: History<S>,
  before: S,
  options: { key?: string; now?: number } & Partial<HistoryLimits<S>> = {}
): History<S> {
  const now = options.now ?? Date.now();
  const key = options.key ?? null;
  const coalesceMs = options.coalesceMs ?? DEFAULT_HISTORY_LIMITS.coalesceMs;

  if (key !== null && key === h.lastKey && now - h.lastAt < coalesceMs && h.past.length > 0) {
    // Same burst: keep the old entry, just extend the burst. A redo branch cannot exist inside a burst.
    return { ...h, future: [], lastAt: now };
  }
  return trim({ past: [...h.past, before], future: [], lastKey: key, lastAt: now }, options);
}

/** Steps back: returns the state to show and the new history, or null when there is nothing to undo. */
export function undoHistory<S>(h: History<S>, current: S): { history: History<S>; state: S } | null {
  if (h.past.length === 0) return null;
  const state = h.past[h.past.length - 1];
  return {
    state,
    history: { past: h.past.slice(0, -1), future: [...h.future, current], lastKey: null, lastAt: 0 },
  };
}

/** Steps forward again after an undo. */
export function redoHistory<S>(h: History<S>, current: S): { history: History<S>; state: S } | null {
  if (h.future.length === 0) return null;
  const state = h.future[h.future.length - 1];
  return {
    state,
    history: { past: [...h.past, current], future: h.future.slice(0, -1), lastKey: null, lastAt: 0 },
  };
}
