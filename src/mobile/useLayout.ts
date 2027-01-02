import { useSyncExternalStore } from 'react';

/*
 * The layout goes by the size of the window, but not by what the on-screen keyboard takes of it: on Android the window
 * gets lower when the keyboard comes up, and a phone held upright would pass for one on its side. A window that only got
 * lower while something is being typed keeps the size it had; turning the device still changes it.
 */

/** Less than any keyboard is high, more than a system bar that comes and goes. */
const KEYBOARD = 120;
const NOT_TYPED_IN = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];

function typing(): boolean {
  const at = document.activeElement;
  if (at instanceof HTMLTextAreaElement) return !at.readOnly;
  if (at instanceof HTMLInputElement) return !at.readOnly && !NOT_TYPED_IN.includes(at.type);
  return at instanceof HTMLElement && at.isContentEditable;
}

let size = { width: 0, height: 0 };
/** The window was lower than `size` when it was last looked at. */
let lowered = false;

function measure(): void {
  const now = { width: window.innerWidth, height: window.innerHeight };
  if (!typing()) size = now;
  else if (now.width === size.width) {
    if (now.height >= size.height) size = now;
  } else {
    // Turned with the keyboard up: what is left of the window says nothing of its height, which was the width.
    size = { width: now.width, height: lowered ? Math.max(now.height, size.width) : now.height };
  }
  lowered = size.height - now.height > KEYBOARD;
}

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
if (typeof window !== 'undefined') {
  size = { width: window.innerWidth, height: window.innerHeight };
  window.addEventListener('resize', () => {
    measure();
    tell();
  });
  // A keyboard that covers the window instead (iPhone, iPad), and the field that it belongs to.
  window.visualViewport?.addEventListener('resize', tell);
  document.addEventListener('focusin', tell);
  document.addEventListener('focusout', tell);
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

/** Room for the page pictures at the side and for sheets beside the page. Only the size of the window decides. */
const isWide = () => size.width >= 700 && size.height >= 500;
export const useWideLayout = (): boolean => useSyncExternalStore(subscribe, isWide);

/** A phone on its side: too low for bars above and below, so the tools stand beside the page. */
const isShort = () => size.height < 480 && size.width > size.height;
export const useShortLayout = (): boolean => useSyncExternalStore(subscribe, isShort);

const isKeyboardUp = () => {
  if (!typing()) return false;
  const view = window.visualViewport;
  // A pinch-zoomed window also shrinks the visual viewport: that is not a keyboard.
  const covered = view && view.scale <= 1.01 ? window.innerHeight - view.height - view.offsetTop : 0;
  return size.height - window.innerHeight > KEYBOARD || covered > KEYBOARD;
};
/** True while the on-screen keyboard is up: what does not belong to the typing gives its room to the page. */
export const useKeyboardUp = (): boolean => useSyncExternalStore(subscribe, isKeyboardUp);

/**
 * How much of the window the on-screen keyboard covers, as the CSS variable `--kb`, so that sheets and bars stay
 * above it where the window itself does not shrink (iPhone, iPad).
 */
export function watchKeyboard(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  const update = () => {
    const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
    // A pinch-zoomed window also shrinks the visual viewport: that is not a keyboard.
    document.documentElement.style.setProperty(
      '--kb',
      view.scale > 1.01 ? '0px' : `${Math.round(covered)}px`
    );
  };
  view.addEventListener('resize', update);
  view.addEventListener('scroll', update);
  update();
  return () => {
    view.removeEventListener('resize', update);
    view.removeEventListener('scroll', update);
  };
}
