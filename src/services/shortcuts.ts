import type { AppLanguage } from '../types/pdf';

/** What a key press asks the app to do. `swallow` means "the browser must not act on it, the app does nothing". */
export type ShortcutCommand =
  | { type: 'present'; fromStart: boolean }
  | { type: 'fullscreen' }
  | { type: 'save' }
  | { type: 'saveAs' }
  | { type: 'open' }
  | { type: 'find' }
  | { type: 'print' }
  | { type: 'fitWidth' }
  | { type: 'zoom'; direction: 1 | -1 }
  | { type: 'closeTab' }
  | { type: 'cycleTab'; direction: 1 | -1 }
  | { type: 'deleteSelected' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'goToPage'; page: number }
  | { type: 'scroll'; direction: 1 | -1 }
  | { type: 'scrollPage'; direction: 1 | -1 }
  | { type: 'swallow' };

export interface ShortcutKeyEvent {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export interface ShortcutContext {
  lang: AppLanguage;
  hasDocument: boolean;
  currentPage: number;
  totalPages: number;
  hasSelectedAnnotation: boolean;
  /** The key was pressed inside a text box, text area or drop-down. */
  inTextField: boolean;
  /** Focus is on a button or link, which use Space themselves. Optional so older callers keep working. */
  onInteractive?: boolean;
}

/**
 * Decides what a key press means. It is a pure function so every shortcut can be tested without a browser;
 * `useKeyboardShortcuts` runs the command it returns.
 *
 * Arrow keys follow the reading direction: in Arabic (right to left) the left arrow goes to the NEXT page,
 * in English it goes to the previous one.
 */
export function resolveShortcut(e: ShortcutKeyEvent, ctx: ShortcutContext): ShortcutCommand | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (e.key === 'F5') return ctx.hasDocument ? { type: 'present', fromStart: e.shiftKey } : null;
  if (e.key === 'F11') return { type: 'fullscreen' };

  if (mod) {
    switch (key) {
      case 's':
        return ctx.hasDocument ? { type: e.shiftKey ? 'saveAs' : 'save' } : { type: 'swallow' };
      case 'o':
        return { type: 'open' };
      case 'f':
        return ctx.hasDocument ? { type: 'find' } : null;
      case 'p':
        return ctx.hasDocument ? { type: 'print' } : null;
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
        return ctx.hasDocument ? { type: 'cycleTab', direction: e.shiftKey ? -1 : 1 } : null;
    }
  }

  if (ctx.inTextField) return null;

  if (mod && key === 'z') return { type: e.shiftKey ? 'redo' : 'undo' };
  if (mod && key === 'y') return { type: 'redo' };
  if ((e.key === 'Delete' || e.key === 'Backspace') && ctx.hasSelectedAnnotation)
    return { type: 'deleteSelected' };

  if (!ctx.hasDocument) return null;

  const { currentPage, totalPages } = ctx;
  const nextArrow = ctx.lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
  const previousArrow = ctx.lang === 'ar' ? 'ArrowRight' : 'ArrowLeft';
  const goNext = e.key === 'PageDown' || (e.key === nextArrow && !ctx.hasSelectedAnnotation);
  const goPrevious = e.key === 'PageUp' || (e.key === previousArrow && !ctx.hasSelectedAnnotation);

  if (goNext) return currentPage < totalPages ? { type: 'goToPage', page: currentPage + 1 } : null;
  if (goPrevious) return currentPage > 1 ? { type: 'goToPage', page: currentPage - 1 } : null;
  if (e.key === ' ' && !ctx.onInteractive) return { type: 'scrollPage', direction: e.shiftKey ? -1 : 1 };
  if (e.key === 'ArrowDown' && !ctx.hasSelectedAnnotation) return { type: 'scroll', direction: 1 };
  if (e.key === 'ArrowUp' && !ctx.hasSelectedAnnotation) return { type: 'scroll', direction: -1 };
  if (e.key === 'Home') return { type: 'goToPage', page: 1 };
  if (e.key === 'End') return { type: 'goToPage', page: totalPages };
  return null;
}
