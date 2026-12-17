import { create } from 'zustand';
import type { SetStateAction } from 'react';
import type * as pdfjsLib from 'pdfjs-dist';
import type {
  OpenPdfDocumentTab,
  PageNumberSettings,
  PdfAnnotation,
  PdfDocumentMetadata,
  PdfFormField,
  SearchMatch,
  WatermarkSettings,
} from '../types/pdf';
import type { WritableFileHandle } from '../platform';
import { APP_AUTHOR, APP_WEBSITE_LABEL } from '../version';

export const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  text: '',
  color: '#2563eb',
  opacity: 0.16,
  fontSize: 48,
  diagonal: true,
};

export const DEFAULT_PAGE_NUMBERS: PageNumberSettings = {
  enabled: false,
  position: 'bottom-center',
  format: 'arabic',
};

export const DEFAULT_METADATA: PdfDocumentMetadata = {
  title: '',
  author: `${APP_AUTHOR} (${APP_WEBSITE_LABEL})`,
  subject: '',
  keywords: 'PDF, UTS Studio',
};

/**
 * What belongs to the document being edited and is kept per tab. These are the fields of an open tab;
 * "the active document" is simply the tab `activeId` points to, so switching tabs copies nothing and a
 * tab can never be out of date.
 */
export interface ActiveDocValues {
  fileName: string;
  desktopFilePath: string | undefined;
  fileHandle: WritableFileHandle | undefined;
  pdfBytes: Uint8Array | null;
  currentPage: number;
  totalPages: number;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  undoStack: PdfAnnotation[][];
  redoStack: PdfAnnotation[][];
  watermark: WatermarkSettings;
  pageNumbers: PageNumberSettings;
  metadata: PdfDocumentMetadata;
}

/** What is shown of the active document right now (rebuilt when a tab is opened or switched to). */
export interface ViewValues {
  pdfDoc: pdfjsLib.PDFDocumentProxy | null;
  basePageWidth: number;
  scale: number;
  isAutoFit: boolean;
  thumbnails: string[];
  thumbnailEpoch: number;
  pagesTextMap: Map<number, string>;
  searchQuery: string;
  searchMatches: SearchMatch[];
  selectedAnnotationId: string | null;
  pageInputText: string;
  /** Asks the scrolling view to jump to a page (`seq` makes repeated requests for the same page count). */
  scrollToPageSignal: { page: number; seq: number } | null;
}

export interface DocumentState extends ViewValues {
  tabs: OpenPdfDocumentTab[];
  activeId: string;
}

// Stable stand-ins for "no document open": selectors must return the same object every time.
const NO_ANNOTATIONS: PdfAnnotation[] = [];
const NO_FIELDS: PdfFormField[] = [];
const NO_STACK: PdfAnnotation[][] = [];
const NO_DOC: ActiveDocValues = {
  fileName: '',
  desktopFilePath: undefined,
  fileHandle: undefined,
  pdfBytes: null,
  currentPage: 1,
  totalPages: 1,
  annotations: NO_ANNOTATIONS,
  formFields: NO_FIELDS,
  undoStack: NO_STACK,
  redoStack: NO_STACK,
  watermark: DEFAULT_WATERMARK,
  pageNumbers: DEFAULT_PAGE_NUMBERS,
  metadata: DEFAULT_METADATA,
};

export function initialViewValues(): ViewValues {
  return {
    pdfDoc: null,
    basePageWidth: 595.28,
    scale: 1,
    isAutoFit: true,
    thumbnails: [],
    thumbnailEpoch: 0,
    pagesTextMap: new Map(),
    searchQuery: '',
    searchMatches: [],
    selectedAnnotationId: null,
    pageInputText: '1',
    scrollToPageSignal: null,
  };
}

/** What changes when another document is shown: no selection, no search, no leftovers. */
export const VIEW_RESET: Pick<ViewValues, 'selectedAnnotationId' | 'searchQuery' | 'searchMatches'> = {
  selectedAnnotationId: null,
  searchQuery: '',
  searchMatches: [],
};

export const useDocStore = create<DocumentState>()(() => ({
  tabs: [],
  activeId: '',
  ...initialViewValues(),
}));

export function activeTabOf(state: Pick<DocumentState, 'tabs' | 'activeId'>): OpenPdfDocumentTab | undefined {
  return state.activeId ? state.tabs.find((tab) => tab.id === state.activeId) : undefined;
}

/** One value of the active document (or its "nothing open" stand-in). Re-renders only when that value changes. */
export function useActiveDoc<K extends keyof ActiveDocValues>(key: K): ActiveDocValues[K] {
  return useDocStore((state) => {
    const tab = activeTabOf(state);
    return (tab ? (tab[key as keyof OpenPdfDocumentTab] ?? NO_DOC[key]) : NO_DOC[key]) as ActiveDocValues[K];
  });
}

function resolve<T>(next: SetStateAction<T>, prev: T): T {
  return typeof next === 'function' ? (next as (value: T) => T)(prev) : next;
}

type ActiveSetters = { [K in keyof ActiveDocValues]: (next: SetStateAction<ActiveDocValues[K]>) => void };
type ViewSetters = { [K in keyof ViewValues]: (next: SetStateAction<ViewValues[K]>) => void };

/**
 * Setters for the active document, with the shape of the one `useState` gives (a value or `prev => next`).
 * They change the active tab; with no tab open they do nothing.
 */
export const setDoc = Object.fromEntries(
  (Object.keys(NO_DOC) as (keyof ActiveDocValues)[]).map((key) => [
    key,
    (next: SetStateAction<ActiveDocValues[typeof key]>) => {
      useDocStore.setState((state) => {
        const tab = activeTabOf(state);
        if (!tab) return state;
        const current = (tab[key as keyof OpenPdfDocumentTab] ?? NO_DOC[key]) as ActiveDocValues[typeof key];
        const value = resolve(next, current);
        if (Object.is(value, current)) return state;
        return { tabs: state.tabs.map((t) => (t.id === tab.id ? { ...t, [key]: value } : t)) };
      });
    },
  ])
) as ActiveSetters;

/** Setters for what is shown of the active document. */
export const setView = Object.fromEntries(
  (Object.keys(initialViewValues()) as (keyof ViewValues)[]).map((key) => [
    key,
    (next: SetStateAction<ViewValues[typeof key]>) => {
      useDocStore.setState((state) => {
        const value = resolve(next, state[key]);
        return Object.is(value, state[key]) ? state : ({ [key]: value } as Pick<ViewValues, typeof key>);
      });
    },
  ])
) as ViewSetters;

/** Remembers that what the active tab holds now is what is on disk (the "unsaved" dot goes away). */
export function markActiveTabSaved(signature: string): void {
  useDocStore.setState((state) => {
    const tab = activeTabOf(state);
    if (!tab) return state;
    return { tabs: state.tabs.map((t) => (t.id === tab.id ? { ...t, savedSignature: signature } : t)) };
  });
}

/** Puts everything back to "nothing open" (tests). */
export function resetDocStore(): void {
  useDocStore.setState({ tabs: [], activeId: '', ...initialViewValues() }, true);
}
