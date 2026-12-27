/**
 * State of the native desktop app's self-update: is it supported, is a newer version waiting, how far
 * is the download. Components read it with selectors; `init()` runs once at start.
 *
 * Nothing here talks to the network unless the build carries an updater configuration
 * (`platform.updates.isEnabled()`), so web, test and unsigned builds never make a request.
 */
import { create } from 'zustand';
import { getPlatform } from '../platform';
import type { AppUpdateInfo } from '../platform/types';
import {
  downloadPercent,
  isAutoCheckDue,
  loadAutoCheck,
  loadLastCheck,
  saveAutoCheck,
  saveLastCheck,
} from '../services/updatePrefs';

export type DesktopUpdateStatus =
  | 'unavailable' // this build cannot update itself (web, test build): show nothing
  | 'idle'
  | 'checking'
  | 'uptodate'
  | 'available'
  | 'installing'
  | 'error';

interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  info: AppUpdateInfo | null;
  /** 0-100 while installing, `null` when the size is unknown. */
  percent: number | null;
  error: string | null;
  /** The error came from installing (not from looking), so the banner offers a retry. */
  installFailed: boolean;
  autoCheck: boolean;
  /** The user closed the banner for this session. */
  bannerDismissed: boolean;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : 'Unknown error';
}

export const useDesktopUpdateStore = create<DesktopUpdateState>(() => ({
  status: 'unavailable',
  info: null,
  percent: null,
  error: null,
  installFailed: false,
  autoCheck: true,
  bannerDismissed: false,
}));

const set = useDesktopUpdateStore.setState;
const get = useDesktopUpdateStore.getState;

let started = false;

export const desktopUpdateActions = {
  /** Finds out whether this build can update itself and, if allowed and due, looks once. */
  async init(now: () => number = Date.now): Promise<void> {
    if (started) return;
    started = true;
    const updates = getPlatform().updates;
    if (!updates) return;
    if (!(await updates.isEnabled())) return;
    const autoCheck = loadAutoCheck();
    set({ status: 'idle', autoCheck });
    if (autoCheck && isAutoCheckDue(loadLastCheck(), now())) {
      await desktopUpdateActions.check({ silent: true, now });
    }
  },

  /** Asks the server. `silent` (the start-up check) keeps a failure quiet: being offline is normal. */
  async check({
    silent = false,
    now = Date.now,
  }: { silent?: boolean; now?: () => number } = {}): Promise<void> {
    const updates = getPlatform().updates;
    const { status } = get();
    if (!updates || status === 'unavailable' || status === 'checking' || status === 'installing') return;
    set({ status: 'checking', error: null, installFailed: false });
    try {
      const info = await updates.check();
      saveLastCheck(now());
      set(info ? { status: 'available', info, bannerDismissed: false } : { status: 'uptodate', info: null });
    } catch (error) {
      set(silent ? { status: 'idle' } : { status: 'error', error: messageOf(error) });
    }
  },

  /** Downloads and installs the announced version, then the app restarts. Callers must have saved the work first. */
  async install(): Promise<void> {
    const updates = getPlatform().updates;
    if (!updates || get().status !== 'available') return;
    set({ status: 'installing', percent: null, error: null, installFailed: false });
    try {
      await updates.install((downloaded, total) => set({ percent: downloadPercent(downloaded, total) }));
    } catch (error) {
      set({
        status: 'error',
        error: messageOf(error),
        percent: null,
        installFailed: true,
        bannerDismissed: false,
      });
    }
  },

  /** After a failed install: asks the server again, so the update is announced anew, and installs it. */
  async retryInstall(): Promise<void> {
    await desktopUpdateActions.check();
    // Still offline, for example: the user asked for an install, so keep offering the retry instead of falling silent.
    if (get().status === 'error') set({ installFailed: true });
    else await desktopUpdateActions.install();
  },

  dismissBanner(): void {
    set({ bannerDismissed: true });
  },

  setAutoCheck(on: boolean): void {
    saveAutoCheck(on);
    set({ autoCheck: on });
  },

  /** For tests only. */
  reset(): void {
    started = false;
    set({
      status: 'unavailable',
      info: null,
      percent: null,
      error: null,
      installFailed: false,
      autoCheck: true,
      bannerDismissed: false,
    });
  },
};
