import { useCallback, useRef, useState } from 'react';

/**
 * State that event handlers can also read as it is now, not as it was last drawn. On a busy device several moves and the
 * lifting of the finger arrive before React draws again, and the last ones would be lost.
 */
export function useLiveState<T>(initial: T) {
  const [drawn, setDrawn] = useState(initial);
  const now = useRef(initial);
  const set = useCallback((next: T) => {
    now.current = next;
    setDrawn(next);
  }, []);
  return [drawn, set, now as { readonly current: T }] as const;
}
