import { useEffect } from 'react';
import { getPlatform } from '../platform';
import { editingCommand } from '../services/shortcuts';
import { showToast, uiActions, useUiStore } from '../state/uiStore';
import { useLatest } from './useLatest';

interface DesktopShellDeps {
  hasUnsavedChanges: boolean;
  /** The user closes the window while there is unsaved work. */
  onCloseRequested: (closeWindow: () => Promise<void>) => void;
}

const LEAVES_THE_APP = /^(?:https?|mailto|tel):/i;

const isTextBox = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || Boolean(target.closest('input, textarea, [contenteditable="true"]')));

/**
 * What a browser does around a web page, and the desktop app has to do itself: asking before the window closes over
 * unsaved work, opening links, showing that a file can be dropped, and keeping the web view's own menu away. On Linux
 * also the keys that edit text.
 */
export function useDesktopShell({ hasUnsavedChanges, onCloseRequested }: DesktopShellDeps): void {
  const { desktop } = getPlatform();
  const latestOnCloseRequested = useLatest(onCloseRequested);

  useEffect(() => desktop?.setUnsavedChanges(hasUnsavedChanges), [desktop, hasUnsavedChanges]);

  useEffect(() => {
    if (!desktop) return;
    const text = (ar: string, en: string) => (useUiStore.getState().lang === 'ar' ? ar : en);

    const stopClose = desktop.onCloseRequested(() => {
      uiActions.setIsPresentationOpen(false); // the question would be behind the slide
      latestOnCloseRequested.current(() => desktop.closeWindow());
    });

    const stopDrag = desktop.onFileDrag((state) => {
      uiActions.setIsDraggingFileOver(state === 'over');
      if (state === 'nothing') {
        showToast(
          text('هذا ليس ملف PDF. اسحب ملفاً بصيغة PDF', 'That is not a PDF file. Drop a PDF file'),
          'problem'
        );
      }
    });

    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement) || !LEAVES_THE_APP.test(link.href)) return;
      event.preventDefault();
      desktop.openExternal(link.href).catch(() => {
        showToast(text(`تعذر فتح الرابط ${link.href}`, `Could not open ${link.href}`), 'problem');
      });
    };

    // The app has its own menu where one is useful. The web view's offers "Refresh" and "Print" of the interface.
    const onContextMenu = (event: MouseEvent) => {
      if (!isTextBox(event.target)) event.preventDefault();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const inOwnBox =
        isTextBox(event.target) && !(event.target as HTMLElement).closest('[data-page-number]');
      const command = desktop.editText && editingCommand(event, inOwnBox);
      if (!command) return;
      event.preventDefault();
      event.stopPropagation();
      void desktop.editText?.(command).catch(() => {});
    };

    // In the capture phase: dialogs keep clicks to themselves.
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true); // the middle button
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      stopClose();
      stopDrag();
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('auxclick', onClick, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [desktop, latestOnCloseRequested]);
}
