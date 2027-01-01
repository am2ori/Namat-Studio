/**
 * A bar under a screen's head takes at most half of what is there: where its rows would take more, it is drawn as one
 * row that is pushed sideways (`SidewaysRow`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * `bar` goes on the bar, which stands in a `data-bar-column` with the screen's `header`; `letter` on an empty box 1rem
 * wide inside it (in the column, for a bar that comes and goes), which tells of the system's size of letters. The rows
 * are measured as rows first, before anything is painted, whenever the room or `what` the bar holds changes. With
 * `beside` the bar stands at the side and stays.
 */
export function useLowRoom<T extends HTMLElement>(what: string, beside = false) {
  const bar = useRef<T | null>(null);
  const letter = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState('');
  const asked = `${room} ${what}`;
  const [verdict, setVerdict] = useState({ asked: '', low: false });
  const low = !beside && verdict.asked === asked && verdict.low;
  useEffect(() => {
    const box = letter.current;
    const column = box?.closest<HTMLElement>('[data-bar-column]');
    if (!box || !column) return;
    const look = () => setRoom(`${column.clientWidth}x${column.clientHeight}@${box.offsetWidth}`);
    const sizes = new ResizeObserver(look);
    sizes.observe(column);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, [beside]);
  useLayoutEffect(() => {
    const own = bar.current;
    const column = own?.closest<HTMLElement>('[data-bar-column]');
    if (beside || !own || !column || verdict.asked === asked) return;
    const head = column.querySelector('header')?.offsetHeight ?? 0;
    setVerdict({ asked, low: own.offsetHeight > (column.clientHeight - head) / 2 });
  }, [beside, asked, verdict]);
  return { bar, letter, low };
}
