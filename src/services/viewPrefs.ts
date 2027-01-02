import type { PageViewMode } from '../types/pdf';

/**
 * How the zoom of a file is decided:
 *  - `width`: the page fills the width of the reading area (follows the window),
 *  - `page`: the whole page is visible, width and height (follows the window),
 *  - `custom`: a fixed scale the reader chose with the zoom buttons or a pinch.
 */
export type ZoomMode = 'width' | 'page' | 'custom';

/** What is remembered for one file: how its pages are laid out and how it is zoomed. */
export interface FileViewPrefs {
  viewMode: PageViewMode;
  zoomMode: ZoomMode;
  /** Only used when `zoomMode` is `custom`. */
  scale: number;
}

/** The part of `Storage` this module needs, so tests can pass a plain object. */
export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = 'namat_view_prefs';
/** Older entries are dropped first, so the list cannot grow without limit. */
export const MAX_VIEW_PREFS = 64;
const MIN_SCALE = 0.35;
const MAX_SCALE = 2.6;
/**
 * On phones and tablets the continuous view of a document with a page much wider than the others goes further, by as
 * much as that page is drawn smaller. What is kept is held to that end once the pages are read (`useViewport`).
 */
const PHONE_MAX_SCALE = 100;

const VIEW_MODES: readonly PageViewMode[] = ['continuous', 'single', 'two-page'];
const ZOOM_MODES: readonly ZoomMode[] = ['width', 'page', 'custom'];

interface StoredEntry extends FileViewPrefs {
  id: string;
}

function defaultStorage(): PrefsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode, sandboxed frame)
  }
}

/** Accepts only well-formed data: anything read from storage may be old, edited or damaged. */
export function sanitizePrefs(raw: unknown): FileViewPrefs | null {
  if (!raw || typeof raw !== 'object') return null;
  const { viewMode, zoomMode, scale } = raw as Partial<FileViewPrefs>;
  if (!VIEW_MODES.includes(viewMode as PageViewMode)) return null;
  if (!ZOOM_MODES.includes(zoomMode as ZoomMode)) return null;
  const numeric = typeof scale === 'number' && Number.isFinite(scale) ? scale : 1;
  return {
    viewMode: viewMode as PageViewMode,
    zoomMode: zoomMode as ZoomMode,
    // A phone may have zoomed out further, to fit wide pages: what it kept is not made larger again.
    scale: Math.max(
      typeof __MOBILE__ === 'boolean' && __MOBILE__ ? 0.05 : MIN_SCALE,
      Math.min(
        typeof __MOBILE__ === 'boolean' && __MOBILE__ ? PHONE_MAX_SCALE : MAX_SCALE,
        +numeric.toFixed(2)
      )
    ),
  };
}

function readEntries(storage: PrefsStorage): StoredEntry[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const entries: StoredEntry[] = [];
    for (const item of parsed) {
      const prefs = sanitizePrefs(item);
      const id = (item as { id?: unknown } | null)?.id;
      if (prefs && typeof id === 'string' && id) entries.push({ id, ...prefs });
    }
    return entries;
  } catch {
    return [];
  }
}

function writeEntries(storage: PrefsStorage, entries: StoredEntry[]): void {
  try {
    if (entries.length === 0) storage.removeItem(STORAGE_KEY);
    else storage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // storage full or blocked: the view simply is not remembered
  }
}

/** The remembered view of a file (its id in "Recent files"), or null when it has none. */
export function loadViewPrefs(
  fileId: string,
  storage: PrefsStorage | null = defaultStorage()
): FileViewPrefs | null {
  if (!storage || !fileId) return null;
  const found = readEntries(storage).find((entry) => entry.id === fileId);
  return found ? { viewMode: found.viewMode, zoomMode: found.zoomMode, scale: found.scale } : null;
}

/** Remembers the view of a file; the most recently saved files are kept, the oldest are dropped. */
export function saveViewPrefs(
  fileId: string,
  prefs: FileViewPrefs,
  storage: PrefsStorage | null = defaultStorage()
): void {
  if (!storage || !fileId) return;
  const clean = sanitizePrefs(prefs);
  if (!clean) return;
  const others = readEntries(storage).filter((entry) => entry.id !== fileId);
  writeEntries(storage, [...others, { id: fileId, ...clean }].slice(-MAX_VIEW_PREFS));
}

/** Forgets one file (it was removed from "Recent files"). */
export function removeViewPrefs(fileId: string, storage: PrefsStorage | null = defaultStorage()): void {
  if (!storage) return;
  const entries = readEntries(storage);
  const kept = entries.filter((entry) => entry.id !== fileId);
  if (kept.length !== entries.length) writeEntries(storage, kept);
}

/** Forgets every file ("Clear recent files"). */
export function clearViewPrefs(storage: PrefsStorage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
