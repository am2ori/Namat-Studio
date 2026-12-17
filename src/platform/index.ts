import { isDesktopHost } from '../services/desktopHost';
import { BrowserPlatform } from './browser';
import { DesktopHostPlatform } from './desktopHost';
import type { PlatformAdapter } from './types';

export type { FileSource, OpenedFile, PlatformAdapter, SaveResult, WritableFileHandle } from './types';

let current: PlatformAdapter | null = null;

/** The platform this page runs on, chosen once: the desktop host injects a token, a browser does not. */
export function getPlatform(): PlatformAdapter {
  if (!current) current = isDesktopHost() ? new DesktopHostPlatform() : new BrowserPlatform();
  return current;
}

/** For tests only. */
export function setPlatformForTests(platform: PlatformAdapter | null): void {
  current = platform;
}
