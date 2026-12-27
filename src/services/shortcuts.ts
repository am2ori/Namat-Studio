import type { AppLanguage } from '../types/pdf';

/** What a key press asks the app to do. `swallow` means "the browser must not act on it, the app does nothing". */
export type ShortcutCommand =
  | { type: 'present'; fromStart: boolean }
  | { type: 'fullscreen' }
  | { type: 'save' }
  | { type: 'saveAs' }
  | { type: 'open' }
  | { type: 'new' }
  | { type: 'find' }
  | { type: 'findNext'; direction: 1 | -1 }
  | { type: 'print' }
  | { type: 'fitWidth' }
  | { type: 'zoom'; direction: 1 | -1 }
  | { type: 'closeTab' }
  | { type: 'cycleTab'; direction: 1 | -1 }
  | { type: 'leaveHome' }
  | { type: 'deleteSelected' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'goToPage'; page: number }
  | { type: 'scroll'; direction: 1 | -1 }
  | { type: 'scrollPage'; direction: 1 | -1 }
  | { type: 'swallow' };

export interface ShortcutKeyEvent {
  key: string;
  /** The place of the key on the keyboard (`KeyS`), the same on every layout. */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey?: boolean;
  /** The key is being held down. */
  repeat?: boolean;
}

export interface ShortcutContext {
  lang: AppLanguage;
  /** A document is on the screen. False on the start page, also while files are open in tabs behind it. */
  hasDocument: boolean;
  /** The start page covers documents that are open in tabs. */
  homeOverDocument?: boolean;
  /** A dialog is open: it keeps the keyboard, and the document behind it must not change. */
  dialogOpen?: boolean;
  /**
   * The app is its own window (the desktop app). A web page leaves Ctrl+R and the like to the browser; here nobody
   * else answers, and the web view underneath would reload the app and lose the work.
   */
  ownWindow?: boolean;
  currentPage: number;
  totalPages: number;
  hasSelectedAnnotation: boolean;
  /** The key was pressed inside a text box, text area or drop-down. */
  inTextField: boolean;
  /** That box is on a page: what is typed in it is in the document's own undo history. */
  onPage?: boolean;
  /** Focus is on a button or link, which use Space themselves. Optional so older callers keep working. */
  onInteractive?: boolean;
}

/** What holding a key down does again and again. Anything else happens once: Ctrl+W held a moment too long closes one file. */
const REPEATABLE = new Set<ShortcutCommand['type']>([
  'findNext',
  'zoom',
  'cycleTab',
  'undo',
  'redo',
  'goToPage',
  'scroll',
  'scrollPage',
]);

const PUNCTUATION: Record<string, string> = {
  Equal: '=',
  Minus: '-',
  NumpadAdd: '+',
  NumpadSubtract: '-',
};

/**
 * The key as a shortcut means it: the typed character, or, where the layout types no Latin letter at all (Arabic,
 * Persian, Russian...), the one printed on the same key of an English keyboard. Layouts that do type Latin letters keep
 * their own places: on a French keyboard Ctrl+Z is where Z is.
 */
export function shortcutKey(e: Pick<ShortcutKeyEvent, 'key' | 'code'>): string {
  const { key, code = '' } = e;
  const place = /^(?:Key([A-Z])|(?:Digit|Numpad)(\d))$/.exec(code);
  const printed = place ? (place[1] ?? place[2]).toLowerCase() : PUNCTUATION[code];
  // An input method (Chinese, Japanese...) hides the character it is about to make.
  if (key === 'Process' || key === 'Unidentified') return printed ?? key;
  // With Shift, an Arabic keyboard types brackets and "~" on letter keys. No Latin layout does.
  if (place?.[1] && /^[[\]{}~]$/.test(key)) return printed ?? key;
  if (/^[\x20-\x7e]+$/.test(key) || /^\p{Script=Latin}$/u.test(key)) {
    return key.length === 1 ? key.toLowerCase() : key; // typed Latin, or a named key like "Escape"
  }
  return printed ?? key;
}

export type EditingCommand = 'Undo' | 'Redo' | 'SelectAll' | 'Copy' | 'Cut' | 'Paste';

/**
 * What a key does to text, where the web view of Linux (WebKitGTK) does nothing by itself: it knows the letters of
 * Ctrl+A, C, X and V only while the keyboard types Latin ones, and has no undo for a text box at all.
 * `inOwnBox`: the focus is in a text box that is not part of the document (that one has the undo of the app).
 */
export function editingCommand(e: ShortcutKeyEvent, inOwnBox: boolean): EditingCommand | null {
  if (!e.ctrlKey || e.metaKey || e.altKey) return null;
  const key = shortcutKey(e);
  if (inOwnBox && key === 'z') return e.shiftKey ? 'Redo' : 'Undo';
  if (inOwnBox && key === 'y') return 'Redo';
  if (e.shiftKey || e.key.toLowerCase() === key) return null;
  return ({ a: 'SelectAll', c: 'Copy', x: 'Cut', v: 'Paste' } as const)[key] ?? null;
}

/** Keys that a web view answers itself: reload, find, print, history, source, caret browsing. */
function belongsToTheWebView(key: string, e: ShortcutKeyEvent, mod: boolean, ctx: ShortcutContext): boolean {
  if (/^F[357]$/.test(key) || key.startsWith('Browser')) return true;
  if (e.altKey) return !ctx.inTextField && (key === 'ArrowLeft' || key === 'ArrowRight');
  return mod && /^[dfgjlnoprstuw]$/.test(key);
}

/**
 * Decides what a key press means. It is a pure function so every shortcut can be tested without a browser;
 * `useKeyboardShortcuts` runs the command it returns.
 *
 * Arrow keys follow the reading direction: in Arabic (right to left) the left arrow goes to the NEXT page,
 * in English it goes to the previous one.
 */
export function resolveShortcut(e: ShortcutKeyEvent, ctx: ShortcutContext): ShortcutCommand | null {
  const key = shortcutKey(e);
  // AltGr types characters and arrives as Ctrl+Alt: never a shortcut.
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
  const meant = resolveCommand(key, e, mod, ctx);
  const command: ShortcutCommand | null =
    meant && e.repeat && !REPEATABLE.has(meant.type) ? { type: 'swallow' } : meant;

  const swallow: ShortcutCommand | null =
    ctx.ownWindow && belongsToTheWebView(key, e, mod, ctx) ? { type: 'swallow' } : null;
  if (!ctx.dialogOpen) return command ?? swallow;
  // Undo and the plain keys (arrows, Space, Delete) belong to what has the focus in the dialog.
  const isAppCommand = command !== null && command.type !== 'undo' && command.type !== 'redo';
  return isAppCommand && (mod || /^F\d+$/.test(key)) ? { type: 'swallow' } : swallow;
}

function resolveCommand(
  key: string,
  e: ShortcutKeyEvent,
  mod: boolean,
  ctx: ShortcutContext
): ShortcutCommand | null {
  if (key === 'F5' && !mod) return ctx.hasDocument ? { type: 'present', fromStart: e.shiftKey } : null;
  if (key === 'F11') return { type: 'fullscreen' };
  if (key === 'F3' && ctx.hasDocument) return { type: 'findNext', direction: e.shiftKey ? -1 : 1 };

  if (mod) {
    switch (key) {
      case 's':
        return ctx.hasDocument ? { type: e.shiftKey ? 'saveAs' : 'save' } : { type: 'swallow' };
      case 'o':
        return { type: 'open' };
      case 'n':
        return e.shiftKey ? null : { type: 'new' };
      case 'f':
        return ctx.hasDocument ? { type: 'find' } : null;
      case 'g':
        return ctx.hasDocument ? { type: 'findNext', direction: e.shiftKey ? -1 : 1 } : null;
      case 'p':
        return ctx.hasDocument ? { type: 'print' } : { type: 'swallow' }; // never a picture of the start page
      case '0':
        return ctx.hasDocument ? { type: 'fitWidth' } : null;
      case '=':
      case '+':
        return ctx.hasDocument ? { type: 'zoom', direction: 1 } : null;
      case '-':
        return ctx.hasDocument ? { type: 'zoom', direction: -1 } : null;
      case 'w':
        return ctx.hasDocument ? { type: 'closeTab' } : null;
      case 'Tab':
        if (ctx.homeOverDocument) return { type: 'leaveHome' };
        return ctx.hasDocument ? { type: 'cycleTab', direction: e.shiftKey ? -1 : 1 } : null;
    }
  }

  if (!ctx.hasDocument) return null;

  if (mod && (!ctx.inTextField || ctx.onPage)) {
    if (key === 'z') return { type: e.shiftKey ? 'redo' : 'undo' };
    if (key === 'y') return { type: 'redo' };
  }
  if (ctx.inTextField) return null;
  if (mod || e.altKey) return null;
  if ((key === 'Delete' || key === 'Backspace') && ctx.hasSelectedAnnotation)
    return { type: 'deleteSelected' };

  const { currentPage, totalPages } = ctx;
  const nextArrow = ctx.lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
  const previousArrow = ctx.lang === 'ar' ? 'ArrowRight' : 'ArrowLeft';
  const goNext = key === 'PageDown' || (key === nextArrow && !ctx.hasSelectedAnnotation);
  const goPrevious = key === 'PageUp' || (key === previousArrow && !ctx.hasSelectedAnnotation);

  if (goNext) return currentPage < totalPages ? { type: 'goToPage', page: currentPage + 1 } : null;
  if (goPrevious) return currentPage > 1 ? { type: 'goToPage', page: currentPage - 1 } : null;
  if (key === ' ' && !ctx.onInteractive) return { type: 'scrollPage', direction: e.shiftKey ? -1 : 1 };
  if (key === 'ArrowDown' && !ctx.hasSelectedAnnotation) return { type: 'scroll', direction: 1 };
  if (key === 'ArrowUp' && !ctx.hasSelectedAnnotation) return { type: 'scroll', direction: -1 };
  if (key === 'Home') return { type: 'goToPage', page: 1 };
  if (key === 'End') return { type: 'goToPage', page: totalPages };
  return null;
}
