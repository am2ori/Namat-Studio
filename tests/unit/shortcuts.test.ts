import { describe, expect, it } from 'vitest';
import {
  editingCommand,
  resolveShortcut,
  shortcutKey,
  type ShortcutContext,
  type ShortcutKeyEvent,
} from '../../src/services/shortcuts';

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

describe('editingCommand', () => {
  it('does for Arabic letters what the web view of Linux does for Latin ones only', () => {
    const arabic = { ش: 'KeyA', ؤ: 'KeyC', ء: 'KeyX', ر: 'KeyV' };
    expect(Object.entries(arabic).map(([k, code]) => editingCommand(ctrl(k, { code }), false))).toEqual([
      'SelectAll',
      'Copy',
      'Cut',
      'Paste',
    ]);
    for (const [k, code] of [
      ['a', 'KeyA'],
      ['c', 'KeyC'],
      ['X', 'KeyX'],
      ['v', 'KeyV'],
    ])
      expect(editingCommand(ctrl(k, { code }), true)).toBeNull();
  });

  it('gives text boxes an undo, and leaves the document its own', () => {
    expect(editingCommand(ctrl('z'), true)).toBe('Undo');
    expect(editingCommand(ctrl('ئ', { code: 'KeyZ' }), true)).toBe('Undo');
    expect(editingCommand(ctrl('Z', { shiftKey: true }), true)).toBe('Redo');
    expect(editingCommand(ctrl('y'), true)).toBe('Redo');
    expect(editingCommand(ctrl('z'), false)).toBeNull();
    expect(editingCommand(ctrl('ئ', { code: 'KeyZ' }), false)).toBeNull();
  });

  it('needs Ctrl alone', () => {
    expect(editingCommand(key('ؤ', { code: 'KeyC' }), true)).toBeNull();
    expect(editingCommand(ctrl('ؤ', { code: 'KeyC', altKey: true }), true)).toBeNull();
    expect(editingCommand(ctrl('}', { code: 'KeyC', shiftKey: true }), true)).toBeNull();
  });
});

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
    for (const k of ['f', '0', '=', '-', 'w', 'Tab']) {
      expect(resolveShortcut(ctrl(k), ctx({ hasDocument: false }))).toBeNull();
    }
    // never a printed picture of the start page
    expect(resolveShortcut(ctrl('p'), ctx({ hasDocument: false }))).toEqual({ type: 'swallow' });
  });

  it('Ctrl+N makes a new document, with or without one open; Ctrl+Shift+N stays with the browser', () => {
    expect(resolveShortcut(ctrl('n'), ctx())).toEqual({ type: 'new' });
    expect(resolveShortcut(ctrl('n'), ctx({ hasDocument: false }))).toEqual({ type: 'new' });
    expect(resolveShortcut(ctrl('N', { shiftKey: true }), ctx())).toBeNull();
  });

  it('F3 and Ctrl+G go through the search results, backwards with Shift', () => {
    for (const next of [key('F3'), ctrl('g')]) {
      expect(resolveShortcut(next, ctx())).toEqual({ type: 'findNext', direction: 1 });
      const previous = { ...next, shiftKey: true };
      expect(resolveShortcut(previous, ctx())).toEqual({ type: 'findNext', direction: -1 });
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
    // a box on the page itself is part of the document: its text is in the document's history
    const onPage = { ...typing, onPage: true };
    expect(resolveShortcut(ctrl('z'), onPage)).toEqual({ type: 'undo' });
    expect(resolveShortcut(ctrl('y'), onPage)).toEqual({ type: 'redo' });
    expect(resolveShortcut(key('Backspace'), onPage)).toBeNull();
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

/** What the same keys send while an Arabic keyboard is active (Windows "Arabic (101)"). */
const ARABIC_KEYS: Record<string, string> = {
  KeyS: 'س',
  KeyO: 'خ',
  KeyN: 'ى',
  KeyF: 'ب',
  KeyG: 'ل',
  KeyP: 'ح',
  KeyW: 'ص',
  KeyZ: 'ئ',
  KeyY: 'غ',
  KeyR: 'ق',
};

describe('keyboards that do not type Latin letters', () => {
  it('every letter shortcut works on an Arabic keyboard', () => {
    const expected: Record<string, string> = {
      KeyS: 'save',
      KeyO: 'open',
      KeyN: 'new',
      KeyF: 'find',
      KeyG: 'findNext',
      KeyP: 'print',
      KeyW: 'closeTab',
      KeyZ: 'undo',
      KeyY: 'redo',
    };
    for (const [code, type] of Object.entries(expected)) {
      expect(resolveShortcut(ctrl(ARABIC_KEYS[code], { code }), ctx())).toMatchObject({ type });
    }
  });

  it('works with Shift too, also where it types a bracket or "~" instead of a letter', () => {
    const shift = { shiftKey: true };
    expect(resolveShortcut(ctrl('ٍ', { code: 'KeyS', ...shift }), ctx())).toEqual({ type: 'saveAs' });
    expect(resolveShortcut(ctrl('~', { code: 'KeyZ', ...shift }), ctx())).toEqual({ type: 'redo' });
    expect(shortcutKey({ key: '[', code: 'KeyF' })).toBe('f');
    expect(shortcutKey({ key: ']', code: 'KeyD' })).toBe('d');
  });

  it('knows the digits and signs: Arabic-Indic zero, plus and minus', () => {
    expect(resolveShortcut(ctrl('٠', { code: 'Digit0' }), ctx())).toEqual({ type: 'fitWidth' });
    expect(resolveShortcut(ctrl('=', { code: 'Equal' }), ctx())).toEqual({ type: 'zoom', direction: 1 });
    expect(resolveShortcut(ctrl('-', { code: 'NumpadSubtract' }), ctx())).toEqual({
      type: 'zoom',
      direction: -1,
    });
  });

  it('works on Persian, Russian and Hebrew keyboards and behind an input method', () => {
    for (const typed of ['س', 'ы', 'ד', 'Process', 'Unidentified']) {
      expect(resolveShortcut(ctrl(typed, { code: 'KeyS' }), ctx())).toEqual({ type: 'save' });
    }
  });

  it('typing Arabic without Ctrl is never a shortcut', () => {
    for (const [code, typed] of Object.entries(ARABIC_KEYS)) {
      expect(resolveShortcut(key(typed, { code }), ctx())).toBeNull();
    }
  });
});

describe('Latin keyboards that place the letters elsewhere', () => {
  it('follows what is printed on the key: French, German and Dvorak', () => {
    // French: "a" sits where an English keyboard has Q, "z" where it has W, "w" where it has Z
    expect(resolveShortcut(ctrl('z', { code: 'KeyW' }), ctx())).toEqual({ type: 'undo' });
    expect(resolveShortcut(ctrl('w', { code: 'KeyZ' }), ctx())).toEqual({ type: 'closeTab' });
    // German: Y and Z change places
    expect(resolveShortcut(ctrl('z', { code: 'KeyY' }), ctx())).toEqual({ type: 'undo' });
    // Dvorak: "s" sits where an English keyboard has ";", and "o" where it has S
    expect(resolveShortcut(ctrl('s', { code: 'Semicolon' }), ctx())).toEqual({ type: 'save' });
    expect(resolveShortcut(ctrl('o', { code: 'KeyS' }), ctx())).toEqual({ type: 'open' });
  });

  it('accented letters keep their own place: a Turkish or Czech key is not a shortcut of the key below it', () => {
    expect(shortcutKey({ key: 'ş', code: 'Semicolon' })).toBe('ş');
    expect(resolveShortcut(ctrl('ě', { code: 'Digit2' }), ctx())).toBeNull();
  });

  it('AltGr (sent as Ctrl+Alt) types a character and is never a shortcut', () => {
    expect(resolveShortcut(ctrl('ś', { code: 'KeyS', altKey: true }), ctx())).toBeNull();
    expect(resolveShortcut(ctrl('s', { code: 'KeyS', altKey: true }), ctx())).toBeNull();
  });
});

describe('the start page over an open document', () => {
  const home = ctx({ hasDocument: false, homeOverDocument: true, ownWindow: true });

  it('nothing acts on the hidden document', () => {
    for (const k of ['s', 'p', 'w', 'f', 'g']) {
      expect(resolveShortcut(ctrl(k), home)).toEqual({ type: 'swallow' });
    }
    expect(resolveShortcut(key('F5'), home)).toEqual({ type: 'swallow' });
    expect(resolveShortcut(ctrl('z'), home)).toBeNull();
    expect(resolveShortcut(key('PageDown'), home)).toBeNull();
    expect(resolveShortcut(key('Delete'), { ...home, hasSelectedAnnotation: true })).toBeNull();
  });

  it('opening and creating still work, and Ctrl+Tab goes back to the document', () => {
    expect(resolveShortcut(ctrl('o'), home)).toEqual({ type: 'open' });
    expect(resolveShortcut(ctrl('n'), home)).toEqual({ type: 'new' });
    expect(resolveShortcut(ctrl('Tab'), home)).toEqual({ type: 'leaveHome' });
  });
});

describe('the keys of the web view under the desktop app', () => {
  const webViewKeys = [
    ...['r', 'p', 'f', 'g', 'j', 'd', 'l', 'u', 't'].map((k) => ctrl(k)),
    ctrl('R', { shiftKey: true }),
    ctrl(ARABIC_KEYS.KeyR, { code: 'KeyR' }),
    ...['F3', 'F5', 'F7', 'BrowserBack', 'BrowserRefresh'].map((k) => key(k)),
    ctrl('F5'),
    key('ArrowLeft', { altKey: true }),
  ];

  it('never reach it, with or without a document', () => {
    for (const event of webViewKeys) {
      for (const hasDocument of [true, false]) {
        const command = resolveShortcut(event, ctx({ hasDocument, ownWindow: true }));
        expect(command, `${event.key} hasDocument=${hasDocument}`).not.toBeNull();
      }
      expect(resolveShortcut(event, ctx({ hasDocument: false, ownWindow: true }))).toEqual({
        type: 'swallow',
      });
    }
  });

  it('stay with the browser on the web', () => {
    for (const event of [ctrl('r'), ctrl('t'), ctrl('F5'), key('F7'), key('ArrowLeft', { altKey: true })]) {
      expect(resolveShortcut(event, ctx({ hasDocument: false }))).toBeNull();
    }
  });

  it('copying, pasting and selecting all are left alone', () => {
    for (const k of ['c', 'v', 'x', 'a']) {
      expect(resolveShortcut(ctrl(k), ctx({ ownWindow: true }))).toBeNull();
    }
  });
});

describe('an open dialog', () => {
  const dialog = ctx({ dialogOpen: true, ownWindow: true, hasSelectedAnnotation: true });

  it('keeps the document behind it from changing', () => {
    for (const k of ['s', 'o', 'n', 'p', 'w', 'f', '=', '0', 'Tab', 'r']) {
      expect(resolveShortcut(ctrl(k), dialog)).toEqual({ type: 'swallow' });
    }
    expect(resolveShortcut(key('F5'), dialog)).toEqual({ type: 'swallow' });
    expect(resolveShortcut(key('Delete'), dialog)).toBeNull();
    expect(resolveShortcut(key('PageDown'), dialog)).toBeNull();
  });

  it('leaves undo to the box the user types in', () => {
    expect(resolveShortcut(ctrl('z'), dialog)).toBeNull();
    expect(resolveShortcut(ctrl('y'), dialog)).toBeNull();
  });
});

describe('a key that is held down', () => {
  it('closes, saves, prints and creates once, and goes on turning pages and zooming', () => {
    const held = { repeat: true };
    for (const k of ['w', 's', 'p', 'n', 'o']) {
      expect(resolveShortcut(ctrl(k), ctx())?.type).not.toBe('swallow');
      expect(resolveShortcut(ctrl(k, held), ctx())).toEqual({ type: 'swallow' });
    }
    expect(resolveShortcut(key('F11', held), ctx())).toEqual({ type: 'swallow' });
    expect(resolveShortcut(key('PageDown', held), ctx())).toEqual({ type: 'goToPage', page: 4 });
    expect(resolveShortcut(ctrl('+', held), ctx())).toEqual({ type: 'zoom', direction: 1 });
    expect(resolveShortcut(ctrl('z', held), ctx())).toEqual({ type: 'undo' });
  });
});
