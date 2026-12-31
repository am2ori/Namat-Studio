/**
 * Everything that is open and can be closed again, in the order it was opened: sheets, the search field, the chosen
 * mark, editing, the pages screen, hidden bars, the reader. One function closes the topmost one. It is what Android's
 * back gesture calls (the native part calls `window.namatBack`) and what Escape does with a keyboard. Closing never
 * throws work away: what was typed or drawn on the page is already part of the document.
 */
import { useEffect, useRef } from 'react';

interface Layer {
  id: number;
  name: string;
  close: () => void;
}

const layers: Layer[] = [];
let nextId = 0;

/** False when there is nothing left to close: then the app itself may be left. */
export function closeTopmost(): boolean {
  const top = layers.pop();
  if (!top) return false;
  top.close();
  return true;
}

export const openLayerNames = (): string[] => layers.map((l) => l.name);

/** Puts something on the list while it is open. */
export function useLayer(open: boolean, name: string, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const id = ++nextId;
    layers.push({ id, name, close: () => latest.current() });
    return () => {
      const at = layers.findIndex((l) => l.id === id);
      if (at >= 0) layers.splice(at, 1);
    };
  }, [open, name]);
}

declare global {
  interface Window {
    /** Closes the topmost open thing; false when there was none. For the native app's back gesture. */
    namatBack?: () => boolean;
  }
}

window.namatBack = closeTopmost;
