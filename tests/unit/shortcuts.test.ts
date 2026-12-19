import { describe, expect, it } from 'vitest';
import { resolveShortcut, type ShortcutContext, type ShortcutKeyEvent } from '../../src/services/shortcuts';

const ctx = (patch: Partial<ShortcutContext> = {}): ShortcutContext => ({
  lang: 'ar',
  hasDocument: true,
  currentPage: 3,
  totalPages: 10,
  hasSelectedAnnotation: false,
  inTextField: false,
  ...patch,
});

const key = (k: string, mods: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});
const ctrl = (k: string, mods: Partial<ShortcutKeyEvent> = {}) => key(k, { ctrlKey: true, ...mods });

describe('resolveShortcut', () => {
  it('save, save as and open', () => {
    expect(resolveShortcut(ctrl('s'), ctx())).toEqual({ type: 'save' });
    expect(resolveShortcut(ctrl('S', { shiftKey: true }), ctx())).toEqual({ type: 'saveAs' });
    expect(resolveShortcut(key('s', { metaKey: true }), ctx())).toEqual({ type: 'save' });
    expect(resolveShortcut(ctrl('o'), ctx({ hasDocument: false }))).toEqual({ type: 'open' });
  });

  it('Ctrl+S is swallowed (no browser "save page") even when nothing is open', () => {
    expect(resolveShortcut(ctrl('s'), ctx({ hasDocument: false }))).toEqual({ type: 'swallow' });
  });

  it('find, print, fit width, zoom, close tab and switch tabs need a document', () => {
    expect(resolveShortcut(ctrl('f'), ctx())).toEqual({ type: 'find' });
    expect(resolveShortcut(ctrl('p'), ctx())).toEqual({ type: 'print' });
    expect(resolveShortcut(ctrl('0'), ctx())).toEqual({ type: 'fitWidth' });
    expect(resolveShortcut(ctrl('='), ctx())).toEqual({ type: 'zoom', direction: 1 });
    expect(resolveShortcut(ctrl('-'), ctx())).toEqual({ type: 'zoom', direction: -1 });
    expect(resolveShortcut(ctrl('w'), ctx())).toEqual({ type: 'closeTab' });
    expect(resolveShortcut(ctrl('Tab'), ctx())).toEqual({ type: 'cycleTab', direction: 1 });
    expect(resolveShortcut(ctrl('Tab', { shiftKey: true }), ctx())).toEqual({
      type: 'cycleTab',
      direction: -1,
    });
    for (const k of ['f', 'p', '0', '=', '-', 'w', 'Tab']) {
      expect(resolveShortcut(ctrl(k), ctx({ hasDocument: false }))).toBeNull();
    }
  });

  it('F5 starts the slideshow (Shift+F5 from the first page); F11 toggles fullscreen', () => {
    expect(resolveShortcut(key('F5'), ctx())).toEqual({ type: 'present', fromStart: false });
    expect(resolveShortcut(key('F5', { shiftKey: true }), ctx())).toEqual({
      type: 'present',
      fromStart: true,
    });
    expect(resolveShortcut(key('F5'), ctx({ hasDocument: false }))).toBeNull();
    expect(resolveShortcut(key('F11'), ctx({ hasDocument: false }))).toEqual({ type: 'fullscreen' });
  });

  it('arrow keys follow the reading direction', () => {
    expect(resolveShortcut(key('ArrowLeft'), ctx({ lang: 'ar' }))).toEqual({ type: 'goToPage', page: 4 });
    expect(resolveShortcut(key('ArrowRight'), ctx({ lang: 'ar' }))).toEqual({ type: 'goToPage', page: 2 });
    expect(resolveShortcut(key('ArrowRight'), ctx({ lang: 'en' }))).toEqual({ type: 'goToPage', page: 4 });
    expect(resolveShortcut(key('ArrowLeft'), ctx({ lang: 'en' }))).toEqual({ type: 'goToPage', page: 2 });
  });

  it('Page keys, Home and End work in both languages and stop at the ends', () => {
    expect(resolveShortcut(key('PageDown'), ctx({ lang: 'en' }))).toEqual({ type: 'goToPage', page: 4 });
    expect(resolveShortcut(key('PageUp'), ctx({ lang: 'ar' }))).toEqual({ type: 'goToPage', page: 2 });
    expect(resolveShortcut(key('Home'), ctx())).toEqual({ type: 'goToPage', page: 1 });
    expect(resolveShortcut(key('End'), ctx())).toEqual({ type: 'goToPage', page: 10 });
    expect(resolveShortcut(key('PageDown'), ctx({ currentPage: 10 }))).toBeNull();
    expect(resolveShortcut(key('PageUp'), ctx({ currentPage: 1 }))).toBeNull();
  });

  it('arrow keys leave a selected annotation alone (they would nudge it), page keys still turn pages', () => {
    expect(resolveShortcut(key('ArrowLeft'), ctx({ hasSelectedAnnotation: true }))).toBeNull();
    expect(resolveShortcut(key('PageDown'), ctx({ hasSelectedAnnotation: true }))).toEqual({
      type: 'goToPage',
      page: 4,
    });
  });

  it('undo, redo and delete work outside text fields only', () => {
    expect(resolveShortcut(ctrl('z'), ctx())).toEqual({ type: 'undo' });
    expect(resolveShortcut(ctrl('y'), ctx())).toEqual({ type: 'redo' });
    expect(resolveShortcut(ctrl('z', { shiftKey: true }), ctx())).toEqual({ type: 'redo' });
    expect(resolveShortcut(key('Delete'), ctx({ hasSelectedAnnotation: true }))).toEqual({
      type: 'deleteSelected',
    });
    expect(resolveShortcut(key('Delete'), ctx())).toBeNull();

    const typing = ctx({ inTextField: true, hasSelectedAnnotation: true });
    expect(resolveShortcut(ctrl('z'), typing)).toBeNull();
    expect(resolveShortcut(key('Backspace'), typing)).toBeNull();
    expect(resolveShortcut(key('ArrowLeft'), typing)).toBeNull();
    // but saving still works while typing in a box
    expect(resolveShortcut(ctrl('s'), typing)).toEqual({ type: 'save' });
  });
});

describe('vertical arrow scrolling', () => {
  it('scrolls the document with the up and down arrows', () => {
    expect(resolveShortcut(key('ArrowDown'), ctx())).toEqual({ type: 'scroll', direction: 1 });
    expect(resolveShortcut(key('ArrowUp'), ctx())).toEqual({ type: 'scroll', direction: -1 });
  });

  it('leaves the arrows alone while typing or when no document is open', () => {
    expect(resolveShortcut(key('ArrowDown'), ctx({ inTextField: true }))).toBeNull();
    expect(resolveShortcut(key('ArrowDown'), ctx({ hasDocument: false }))).toBeNull();
  });
});

describe('space bar paging', () => {
  it('scrolls a screen down, and up with shift', () => {
    expect(resolveShortcut(key(' '), ctx())).toEqual({ type: 'scrollPage', direction: 1 });
    expect(resolveShortcut(key(' ', { shiftKey: true }), ctx())).toEqual({
      type: 'scrollPage',
      direction: -1,
    });
  });

  it('does not steal the space bar from buttons or text boxes', () => {
    expect(resolveShortcut(key(' '), ctx({ onInteractive: true }))).toBeNull();
    expect(resolveShortcut(key(' '), ctx({ inTextField: true }))).toBeNull();
  });
});
