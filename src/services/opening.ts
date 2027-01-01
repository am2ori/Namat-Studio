/**
 * Phones: which document is being opened, from the moment the app knows of one until it is on the screen. A document
 * from a cloud may have to be downloaded first, and a large one takes seconds.
 */

/** Shorter than this, and nothing is said: a small file must not make the screen flash. */
const SAY_AFTER = 300;
/**
 * The same while there is no name: the app asks at every start whether a document waits, and on a slow phone that
 * question alone takes longer than a moment, with nothing to open.
 */
const SAY_UNNAMED_AFTER = 1000;

/** Said by the native side while it takes documents in, oldest first. */
let coming: { name: string; number: number }[] = [];
let announced = 0;
/** What the page is waiting for or opening, in the order in which it got them. */
const held = new Set<{ name: string }>();
const heldFor = new WeakMap<object, () => void>();

let shown: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let timerFor = 0;
const listeners = new Set<() => void>();

/** The one at work now: the page opens in order, and the native side is at the last it announced. */
function current(): string | null {
  const named = [...held].find((one) => one.name);
  if (named) return named.name;
  const last = coming[coming.length - 1];
  if (last) return last.name;
  return held.size > 0 ? '' : null;
}

function show(name: string | null): void {
  if (name === shown) return;
  shown = name;
  listeners.forEach((listener) => listener());
}

function changed(): void {
  const name = current();
  if (name === null) {
    clearTimeout(timer);
    timer = undefined;
    show(null);
  } else if (shown !== null) show(name);
  else {
    const wait = name ? SAY_AFTER : SAY_UNNAMED_AFTER;
    if (timer !== undefined && wait === timerFor) return;
    clearTimeout(timer);
    timerFor = wait;
    timer = setTimeout(() => {
      timer = undefined;
      show(current());
    }, wait);
  }
}

/** Something is being opened until the returned function is called. The name may be empty. */
function hold(name: string): () => void {
  const one = { name };
  held.add(one);
  changed();
  return () => {
    if (held.delete(one)) changed();
  };
}

export const opening = {
  hold,
  /** `done` of a hold goes with the document from here: `done(file)` ends it. */
  handOn(file: object, done: () => void): void {
    heldFor.set(file, done);
  },
  done(file: object): void {
    const end = heldFor.get(file);
    heldFor.delete(file);
    end?.();
  },
  /** The native side begins to take a document in. */
  announce(name: string): void {
    coming.push({ name, number: ++announced });
    changed();
  },
  /** For `withdraw`. */
  mark: () => announced,
  /** What was announced after `mark` has arrived, or will not. */
  withdraw(mark: number): void {
    coming = coming.filter((one) => one.number <= mark);
    changed();
  },
  /** So many announced documents have arrived, or will not. */
  arrived(count: number): void {
    coming = coming.slice(count);
    changed();
  },
  /** The name of the document that has been opening for a while (it may be empty), else `null`. */
  shown: () => shown,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
