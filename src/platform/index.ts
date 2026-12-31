import { isDesktopHost } from '../services/desktopHost';
import { BrowserPlatform, isStandalonePwa } from './browser';
import { DesktopHostPlatform } from './desktopHost';
import { isTauriRuntime, TauriPlatform } from './tauri';
import type { PlatformAdapter } from './types';

export { isStandalonePwa };
export type {
  DesktopShell,
  FileDragState,
  FileSource,
  OpenedFile,
  PlatformAdapter,
  SaveResult,
  ShareResult,
  WritableFileHandle,
} from './types';

let current: PlatformAdapter | null = null;

/**
 * The platform this page runs on, chosen once:
 * 1. Tauri v2 native desktop shell (`window.__TAURI_INTERNALS__`)
 * 2. Legacy Windows desktop host (injected session token)
 * 3. Browser / installed PWA
 */
export function getPlatform(): PlatformAdapter {
  if (!current) {
    // The desktop shells are not part of the phone apps: their code stays out of that build.
    if (!__MOBILE__ && isTauriRuntime()) {
      current = new TauriPlatform();
    } else if (!__MOBILE__ && isDesktopHost()) {
      current = new DesktopHostPlatform();
    } else {
      current = new BrowserPlatform();
    }
  }
  return current;
}

/** For tests only. */
export function setPlatformForTests(platform: PlatformAdapter | null): void {
  current = platform;
}
