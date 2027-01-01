import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ZoomPoint } from './useKeepPlace';
import { resolveShortcut, type ShortcutCommand, type ShortcutContext } from '../services/shortcuts';

export interface ShortcutHandlers {
  context: Omit<ShortcutContext, 'inTextField' | 'onPage' | 'onInteractive' | 'dialogOpen'>;
  /** While the slideshow is open it handles its own keys. */
  paused: boolean;
  run: (command: ShortcutCommand) => void;
  /** Ctrl + mouse wheel, or a trackpad pinch (sent by browsers as Ctrl + wheel). `delta` is the scale change. */
  zoomByWheel: (delta: number, about: ZoomPoint) => void;
}

/**
 * Listens for the app's keyboard shortcuts and Ctrl + wheel zoom. The listeners are attached once; they
 * always call the latest handlers, so nothing is re-bound on every render.
 */
export function useKeyboardShortcuts(handlers: ShortcutHandlers): void {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const { context, paused, run } = latest.current;
      if (paused) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const tag = target?.tagName;
      const isCheckbox = target instanceof HTMLInputElement && target.type === 'checkbox'; // uses only Space
      const inTextField = (tag === 'INPUT' && !isCheckbox) || tag === 'TEXTAREA' || tag === 'SELECT';
      const onPage = Boolean(target?.closest('[data-page-number]'));
      const onInteractive =
        isCheckbox || tag === 'BUTTON' || tag === 'A' || target?.isContentEditable === true;
      const dialogOpen = document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
      const command = resolveShortcut(event, {
        ...context,
        inTextField,
        onPage,
        onInteractive,
        dialogOpen,
      });
      if (!command) return;
      event.preventDefault();
      if (command.type !== 'swallow') run(command);
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // Proportional to the gesture: a trackpad pinch sends many tiny deltas, a mouse wheel a few big ones.
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      latest.current.zoomByWheel(Math.max(-0.25, Math.min(0.25, -pixels * 0.0015)), {
        x: event.clientX,
        y: event.clientY,
        at: performance.now(),
      });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);
}
