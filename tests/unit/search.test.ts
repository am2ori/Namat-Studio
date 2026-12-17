import { beforeEach, describe, expect, it } from 'vitest';
import { refreshSearchMatches, runSearch } from '../../src/actions/search';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  activeTabOf,
  resetDocStore,
  setView,
  useDocStore,
} from '../../src/state/documentStore';
import type { OpenPdfDocumentTab } from '../../src/types/pdf';

const pages = (entries: Record<number, string>) => new Map(Object.entries(entries).map(([k, v]) => [Number(k), v]));
const page = () => activeTabOf(useDocStore.getState())!.currentPage;

describe('search', () => {
  beforeEach(() => {
    resetDocStore();
    const tab: OpenPdfDocumentTab = {
      id: 't1',
      fileName: 'a.pdf',
      pdfBytes: new Uint8Array([1]),
      currentPage: 1,
      totalPages: 4,
      annotations: [],
      formFields: [],
      undoStack: [],
      redoStack: [],
      watermark: { ...DEFAULT_WATERMARK },
      pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
      metadata: { ...DEFAULT_METADATA },
    };
    useDocStore.setState({ tabs: [tab], activeId: 't1' });
    setView.pagesTextMap(pages({ 1: 'مقدمة', 3: 'عقد الإيجار السنوي', 4: 'Annual lease agreement' }));
  });

  it('remembers the query, lists the matches and goes to the first one', () => {
    runSearch('lease');
    expect(useDocStore.getState().searchQuery).toBe('lease');
    expect(useDocStore.getState().searchMatches.map((m) => m.pageNumber)).toEqual([4]);
    expect(page()).toBe(4);
  });

  it('finds Arabic text regardless of the hamza / alef form', () => {
    runSearch('الايجار');
    expect(useDocStore.getState().searchMatches.map((m) => m.pageNumber)).toEqual([3]);
    expect(page()).toBe(3);
  });

  it('no match: the list is empty and the page stays', () => {
    runSearch('zzz');
    expect(useDocStore.getState().searchMatches).toEqual([]);
    expect(page()).toBe(1);
  });

  it('an empty query clears the matches', () => {
    runSearch('lease');
    runSearch('');
    expect(useDocStore.getState().searchMatches).toEqual([]);
  });

  it('when the text index grows, matches are updated without moving the page', () => {
    runSearch('lease');
    setDoc(2);
    setView.pagesTextMap(pages({ 1: 'lease on page one', 3: 'x', 4: 'Annual lease agreement' }));
    refreshSearchMatches();
    expect(useDocStore.getState().searchMatches.map((m) => m.pageNumber)).toEqual([1, 4]);
    expect(page()).toBe(2);
  });
});

function setDoc(p: number) {
  useDocStore.setState((s) => ({ tabs: s.tabs.map((t) => ({ ...t, currentPage: p })) }));
}
