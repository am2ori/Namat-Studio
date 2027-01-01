/**
 * For buttons that add something and stay where they are ("Duplicate", "Blank page", "Check mark", "Date"): many people
 * press everything twice, and the second press must not add a second one. With another button pressed in between it is
 * not that. `doublePress` is about what lies below a button that went away.
 */
const TIME = 350;

let pressed: Element | null = null;
/** Goes up each time another button than the last one is pressed. */
let turn = 0;
globalThis.window?.addEventListener(
  'pointerdown',
  (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (button !== pressed) turn += 1;
    pressed = button;
  },
  true
);

const last = new Map<string, { at: number; turn: number }>();

/** Was the same asked for a moment ago, by the same button? */
export function isSecondPress(what: string): boolean {
  const now = performance.now();
  const before = last.get(what);
  if (before && before.turn === turn && now - before.at < TIME) return true;
  last.set(what, { at: now, turn });
  return false;
}
