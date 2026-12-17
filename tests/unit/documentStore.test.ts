import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  VIEW_RESET,
  activeTabOf,
  markActiveTabSaved,
  resetDocStore,
  setDoc,
  setView,
  useDocStore,
} from '../../src/state/documentStore';
import { editSignature, hasUnsavedChanges } from '../../src/services/dirtyState';
import type { OpenPdfDocumentTab, PdfAnnotation } from '../../src/types/pdf';

function makeTab(id: string, extra: Partial<OpenPdfDocumentTab> = {}): OpenPdfDocumentTab {
  const base: OpenPdfDocumentTab = {
    id,
    fileName: `${id}.pdf`,
    pdfBytes: new Uint8Array([1, 2, 3]),
    currentPage: 1,
    totalPages: 3,
    annotations: [],
    formFields: [],
    undoStack: [],
    redoStack: [],
    watermark: { ...DEFAULT_WATERMARK },
    pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
    metadata: { title: id, author: 'a', subject: '', keywords: '' },
    ...extra,
  };
  base.savedSignature = editSignature(base);
  return base;
}

const note = (id: string): PdfAnnotation => ({ id, type: 'rect', page: 1 }) as unknown as PdfAnnotation;

function open(...tabs: OpenPdfDocumentTab[]) {
  useDocStore.setState({ tabs, activeId: tabs[tabs.length - 1].id });
}
const tabById = (id: string) => useDocStore.getState().tabs.find((t) => t.id === id)!;

describe('document store', () => {
  beforeEach(() => resetDocStore());

  it('with nothing open there is no active tab, and the setters do nothing', () => {
    expect(activeTabOf(useDocStore.getState())).toBeUndefined();
    setDoc.annotations([note('a')]);
    setDoc.currentPage(5);
    expect(useDocStore.getState().tabs).toEqual([]);
  });

  it('setters change only the tab on screen, with a value or with prev => next', () => {
    open(makeTab('one'), makeTab('two'));
    setDoc.annotations([note('a')]);
    setDoc.annotations((prev) => [...prev, note('b')]);
    setDoc.currentPage(2);
    expect(tabById('two').annotations.map((a) => a.id)).toEqual(['a', 'b']);
    expect(tabById('two').currentPage).toBe(2);
    expect(tabById('one').annotations).toEqual([]);
    expect(tabById('one').currentPage).toBe(1);

    // another tab on screen: the changes go there
    useDocStore.setState({ activeId: 'one' });
    setDoc.fileName('renamed.pdf');
    expect(tabById('one').fileName).toBe('renamed.pdf');
    expect(tabById('two').fileName).toBe('two.pdf');
  });

  it('a change is part of the tab at once: the unsaved mark never lags behind an edit', () => {
    open(makeTab('one'));
    expect(hasUnsavedChanges(tabById('one'))).toBe(false);
    setDoc.watermark((w) => ({ ...w, enabled: true, text: 'DRAFT' }));
    expect(hasUnsavedChanges(tabById('one'))).toBe(true);
    markActiveTabSaved(editSignature(tabById('one')));
    expect(hasUnsavedChanges(tabById('one'))).toBe(false);
  });

  it('marking saved only touches the tab on screen', () => {
    open(makeTab('one'), makeTab('two'));
    useDocStore.setState({ activeId: 'one' });
    setDoc.metadata((m) => ({ ...m, title: 'changed' }));
    useDocStore.setState({ activeId: 'two' });
    setDoc.metadata((m) => ({ ...m, title: 'changed too' }));
    markActiveTabSaved(editSignature(tabById('two')));
    expect(hasUnsavedChanges(tabById('one'))).toBe(true);
    expect(hasUnsavedChanges(tabById('two'))).toBe(false);
  });

  it('setting a value to what it already is notifies nobody', () => {
    open(makeTab('one'));
    const listener = vi.fn();
    const stop = useDocStore.subscribe(listener);
    setDoc.currentPage(1);
    setDoc.fileName('one.pdf');
    setView.scale(1);
    setView.searchQuery('');
    expect(listener).not.toHaveBeenCalled();
    setDoc.currentPage(2);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('what is shown of the document is separate from the tab, and a switch resets selection and search', () => {
    open(makeTab('one'), makeTab('two'));
    setView.selectedAnnotationId('x');
    setView.searchQuery('word');
    setView.scale(1.5);
    expect(tabById('two')).not.toHaveProperty('scale');

    // what App does when another tab is shown: one update
    useDocStore.setState({ activeId: 'one', scale: 0.8, ...VIEW_RESET });
    const state = useDocStore.getState();
    expect(state.activeId).toBe('one');
    expect(state.scale).toBe(0.8);
    expect(state.selectedAnnotationId).toBeNull();
    expect(state.searchQuery).toBe('');
    expect(state.searchMatches).toEqual([]);
  });

  it('an edit made in one tab survives going to another tab and back', () => {
    open(makeTab('one'), makeTab('two'));
    useDocStore.setState({ activeId: 'one' });
    setDoc.annotations([note('mine')]);
    setDoc.currentPage(3);
    useDocStore.setState({ activeId: 'two' });
    setDoc.annotations([note('theirs')]);
    useDocStore.setState({ activeId: 'one' });
    expect(activeTabOf(useDocStore.getState())!.annotations.map((a) => a.id)).toEqual(['mine']);
    expect(activeTabOf(useDocStore.getState())!.currentPage).toBe(3);
  });
});
