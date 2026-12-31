import { isDesktopHost } from '../services/desktopHost';
import { BrowserPlatform, isStandalonePwa } from './browser';
import { DesktopHostPlatform } from './desktopHost';
import { MobileNativePlatform, nativeDocumentPlugin } from './mobileNative';
import { isTauriRuntime, TauriPlatform } from './tauri';
import type { PlatformAdapter } from './types';

export { isStandalonePwa };
export type {
  DesktopShell,
  FileDragState,
  FileSource,
  KnownFiles,
  OpenedFile,
  PlatformAdapter,
  SaveResult,
  ShareResult,
  WritableFileHandle,
} from './types';

let current: PlatformAdapter | null = null;

/**
 * The platform this page runs on, chosen once:
 * 1. Android or iPhone/iPad app (only in the phones' own build, `__MOBILE__`)
 * 2. Tauri v2 native desktop shell (`window.__TAURI_INTERNALS__`)
 * 3. Legacy Windows desktop host (injected session token)
 * 4. Browser / installed PWA
 */
export function getPlatform(): PlatformAdapter {
  if (!current) {
    // The desktop shells are not part of the phone apps: their code stays out of that build.
    const native = __MOBILE__ ? nativeDocumentPlugin() : undefined;
    if (native) {
      current = new MobileNativePlatform(native);
    } else if (!__MOBILE__ && isTauriRuntime()) {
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
