import { beforeEach, describe, expect, it, vi } from 'vitest';

// Saving and fullscreen need a browser; here only "which shortcut does what" is under test.
const save = vi.hoisted(() => ({ saveOverwriteOriginal: vi.fn(), saveAsNewFile: vi.fn() }));
const app = vi.hoisted(() => ({ toggleFullscreen: vi.fn() }));
vi.mock('../../src/actions/save', () => save);
vi.mock('../../src/actions/app', () => app);

import { MAX_ZOOM, MIN_ZOOM, handleKeyDown, handleWheel } from '../../src/actions/shortcuts';
import {
  DEFAULT_METADATA,
  DEFAULT_PAGE_NUMBERS,
  DEFAULT_WATERMARK,
  activeTabOf,
  resetDocStore,
  setView,
  useDocStore,
} from '../../src/state/documentStore';
import { resetUiStore, setUi, useUiStore } from '../../src/state/uiStore';
import type { OpenPdfDocumentTab, PdfAnnotation } from '../../src/types/pdf';

const note = (id: string): PdfAnnotation => ({ id, type: 'rect', pageNumber: 1 }) as unknown as PdfAnnotation;
const tab = () => activeTabOf(useDocStore.getState())!;

function openDoc(extra: Partial<OpenPdfDocumentTab> = {}) {
  const t: OpenPdfDocumentTab = {
    id: 't1',
    fileName: 'a.pdf',
    pdfBytes: new Uint8Array([1]),
    currentPage: 2,
    totalPages: 5,
    annotations: [],
    formFields: [],
    undoStack: [],
    redoStack: [],
    watermark: { ...DEFAULT_WATERMARK },
    pageNumbers: { ...DEFAULT_PAGE_NUMBERS },
    metadata: { ...DEFAULT_METADATA },
    ...extra,
  };
  // a stand-in for the PDF.js document: shortcuts only check that one is open
  useDocStore.setState({ tabs: [t], activeId: 't1', pdfDoc: {} as never });
}

function key(k: string, opts: Partial<KeyboardEvent> & { tag?: string } = {}) {
  const { tag, ...rest } = opts;
  const e = {
    key: k,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target: { tagName: tag ?? 'BODY' },
    preventDefault: vi.fn(),
    ...rest,
  };
  return e as unknown as KeyboardEvent & { preventDefault: ReturnType<typeof vi.fn> };
}

function press(e: ReturnType<typeof key>, openFiles = vi.fn()) {
  handleKeyDown(e, openFiles);
  return openFiles;
}

describe('keyboard shortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDocStore();
    resetUiStore();
  });

  it('F5 starts the slideshow when a document is open, and does nothing otherwise', () => {
    const none = key('F5');
    press(none);
    expect(none.preventDefault).not.toHaveBeenCalled();
    expect(useUiStore.getState().isPresentationOpen).toBe(false);

    openDoc();
    press(key('F5'));
    expect(useUiStore.getState().isPresentationOpen).toBe(true);
    expect(tab().currentPage).toBe(2);
  });

  it('Shift+F5 starts the slideshow from the first page', () => {
    openDoc();
    press(key('F5', { shiftKey: true }));
    expect(useUiStore.getState().isPresentationOpen).toBe(true);
    expect(tab().currentPage).toBe(1);
  });

  it('while the slideshow is open the page shortcuts are left to it', () => {
    openDoc();
    setUi.isPresentationOpen(true);
    const e = key('PageDown');
    press(e);
    expect(tab().currentPage).toBe(2);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('F11 toggles fullscreen', () => {
    press(key('F11'));
    expect(app.toggleFullscreen).toHaveBeenCalledTimes(1);
  });

  it('Ctrl/Cmd+S saves over the file, Shift adds Save As, and nothing is saved without a document', () => {
    press(key('s', { ctrlKey: true }));
    expect(save.saveOverwriteOriginal).not.toHaveBeenCalled();

    openDoc();
    const e = key('S', { ctrlKey: true });
    press(e);
    press(key('s', { metaKey: true }));
    expect(e.preventDefault).toHaveBeenCalled(); // the browser's own "save page" never opens
    expect(save.saveOverwriteOriginal).toHaveBeenCalledTimes(2);
    press(key('s', { ctrlKey: true, shiftKey: true }));
    expect(save.saveAsNewFile).toHaveBeenCalledTimes(1);
    expect(save.saveOverwriteOriginal).toHaveBeenCalledTimes(2);
  });

  it('Ctrl+O opens the file chooser', () => {
    const open = press(key('o', { ctrlKey: true }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('inside a text field the editing and page keys are not shortcuts, but saving still is', () => {
    openDoc({ annotations: [note('a')] });
    setView.selectedAnnotationId('a');
    for (const k of ['Delete', 'PageDown', 'Home']) press(key(k, { tag: 'INPUT' }));
    press(key('z', { ctrlKey: true, tag: 'TEXTAREA' }));
    expect(tab().annotations).toHaveLength(1);
    expect(tab().currentPage).toBe(2);
    press(key('s', { ctrlKey: true, tag: 'INPUT' }));
    expect(save.saveOverwriteOriginal).toHaveBeenCalledTimes(1);
  });

  it('Delete / Backspace remove the selected item only', () => {
    openDoc({ annotations: [note('a'), note('b')] });
    const idle = key('Delete');
    press(idle);
    expect(tab().annotations).toHaveLength(2);
    expect(idle.preventDefault).not.toHaveBeenCalled();

    setView.selectedAnnotationId('a');
    press(key('Backspace'));
    expect(tab().annotations.map((a) => a.id)).toEqual(['b']);
    expect(useDocStore.getState().selectedAnnotationId).toBeNull();
  });

  it('Ctrl+Z undoes and Ctrl+Y redoes', () => {
    openDoc({ annotations: [note('a')], undoStack: [[]], redoStack: [] });
    press(key('z', { ctrlKey: true }));
    expect(tab().annotations).toHaveLength(0);
    press(key('y', { ctrlKey: true }));
    expect(tab().annotations).toHaveLength(1);
  });

  it('PageDown / Left arrow go forward, PageUp / Right arrow go back (right-to-left layout), within the document', () => {
    openDoc({ currentPage: 4, totalPages: 5 });
    press(key('PageDown'));
    expect(tab().currentPage).toBe(5);
    const stop = key('ArrowLeft');
    press(stop);
    expect(tab().currentPage).toBe(5);
    expect(stop.preventDefault).not.toHaveBeenCalled();
    press(key('PageUp'));
    press(key('ArrowRight'));
    expect(tab().currentPage).toBe(3);

    openDoc({ currentPage: 1, totalPages: 5 });
    press(key('ArrowRight'));
    expect(tab().currentPage).toBe(1);
  });

  it('with an item selected the arrow keys are left alone (they nudge the item)', () => {
    openDoc({ currentPage: 3, annotations: [note('a')] });
    setView.selectedAnnotationId('a');
    press(key('ArrowLeft'));
    press(key('ArrowRight'));
    expect(tab().currentPage).toBe(3);
    press(key('PageDown')); // the page keys still work
    expect(tab().currentPage).toBe(4);
  });

  it('Home and End go to the first and the last page', () => {
    openDoc({ currentPage: 3, totalPages: 7 });
    press(key('End'));
    expect(tab().currentPage).toBe(7);
    press(key('Home'));
    expect(tab().currentPage).toBe(1);
  });
});

describe('Ctrl + wheel zoom', () => {
  beforeEach(() => resetDocStore());
  const wheel = (deltaY: number, opts: Partial<WheelEvent> = {}) =>
    ({ deltaY, ctrlKey: false, metaKey: false, preventDefault: vi.fn(), ...opts }) as unknown as WheelEvent & {
      preventDefault: ReturnType<typeof vi.fn>;
    };

  it('zooms in and out by 0.1 and stops following the window width', () => {
    setView.scale(1);
    const up = wheel(-100, { ctrlKey: true });
    handleWheel(up);
    expect(useDocStore.getState().scale).toBe(1.1);
    expect(useDocStore.getState().isAutoFit).toBe(false);
    expect(up.preventDefault).toHaveBeenCalled();
    handleWheel(wheel(100, { metaKey: true }));
    expect(useDocStore.getState().scale).toBe(1);
  });

  it('stays between the minimum and the maximum', () => {
    setView.scale(MAX_ZOOM);
    handleWheel(wheel(-1, { ctrlKey: true }));
    expect(useDocStore.getState().scale).toBe(MAX_ZOOM);
    setView.scale(MIN_ZOOM);
    handleWheel(wheel(1, { ctrlKey: true }));
    expect(useDocStore.getState().scale).toBe(MIN_ZOOM);
  });

  it('a plain wheel scrolls as usual', () => {
    setView.scale(1);
    const e = wheel(-100);
    handleWheel(e);
    expect(useDocStore.getState().scale).toBe(1);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});
