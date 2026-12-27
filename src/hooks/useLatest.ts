import { useLayoutEffect, useRef } from 'react';

/** Always holds the value of the last render, for code that runs later (listeners, queued work). */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
