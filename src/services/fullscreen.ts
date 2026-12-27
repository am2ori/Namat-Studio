import { getPlatform } from '../platform';

/**
 * Full screen. In a browser and in most web views the page fills the screen itself. WebKitGTK 2.50 (Ubuntu 22.04)
 * crashes the whole app when a page does that, so on Linux the window fills it. Everything else stays as in a browser:
 * Escape leaves full screen, and `fullscreenchange` tells about it.
 */
let isWindowFull = false;

export const isFullscreen = (): boolean => isWindowFull || Boolean(document.fullscreenElement);

function leaveWithEscape(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  setFullscreen(false).catch(() => {});
}

function windowIsNow(full: boolean): void {
  isWindowFull = full;
  if (full) window.addEventListener('keydown', leaveWithEscape, true);
  else window.removeEventListener('keydown', leaveWithEscape, true);
  document.dispatchEvent(new Event('fullscreenchange'));
}

/** Rejects when the screen cannot be filled. */
export async function setFullscreen(full: boolean): Promise<void> {
  if (full === isFullscreen()) return;
  const setWindow = getPlatform().desktop?.setFullscreen;
  if (!setWindow) {
    await (full ? document.documentElement.requestFullscreen() : document.exitFullscreen());
    return;
  }
  windowIsNow(full);
  try {
    await setWindow(full);
  } catch (error) {
    windowIsNow(!full);
    throw error;
  }
}
