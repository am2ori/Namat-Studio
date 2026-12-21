import { useEffect, useLayoutEffect, useRef } from 'react';
import { resolveShortcut, type ShortcutCommand, type ShortcutContext } from '../services/shortcuts';

export interface ShortcutHandlers {
  context: Omit<ShortcutContext, 'inTextField'>;
  /** While the slideshow is open it handles its own keys. */
  paused: boolean;
  run: (command: ShortcutCommand) => void;
  /** Ctrl + mouse wheel, or a trackpad pinch (sent by browsers as Ctrl + wheel). `delta` is the scale change. */
  zoomByWheel: (delta: number) => void;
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
      const tag = (event.target as HTMLElement | null)?.tagName;
      const inTextField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const onInteractive =
        tag === 'BUTTON' || tag === 'A' || (event.target as HTMLElement | null)?.isContentEditable === true;
      const command = resolveShortcut(event, { ...context, inTextField, onInteractive });
      if (!command) return;
      event.preventDefault();
      if (command.type !== 'swallow') run(command);
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      // Proportional to the gesture: a trackpad pinch sends many tiny deltas, a mouse wheel a few big ones.
      const pixels = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      latest.current.zoomByWheel(Math.max(-0.25, Math.min(0.25, -pixels * 0.0015)));
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);
}
