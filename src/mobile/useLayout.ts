import { useSyncExternalStore } from 'react';

/** Room for the page pictures at the side and for sheets beside the page. Only the size of the window decides. */
const isWide = () => window.innerWidth >= 700 && window.innerHeight >= 500;

function subscribe(onChange: () => void) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}

export const useWideLayout = (): boolean => useSyncExternalStore(subscribe, isWide);

/** A phone on its side: too low for bars above and below, so the tools stand beside the page. */
const isShort = () => window.innerHeight < 480 && window.innerWidth > window.innerHeight;
export const useShortLayout = (): boolean => useSyncExternalStore(subscribe, isShort);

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
