import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setPlatformForTests } from '../../src/platform';
import type { AppUpdater, PlatformAdapter } from '../../src/platform/types';
import { desktopUpdateActions, useDesktopUpdateStore } from '../../src/state/desktopUpdateStore';

const NEW_VERSION = { version: '2.2.0', currentVersion: '2.1.0', notes: 'Fixes', date: null };

function memoryLocalStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => void (data[key] = value),
  });
  return data;
}

function fakePlatform(updates: Partial<AppUpdater> | undefined): PlatformAdapter {
  return {
    kind: 'tauri',
    updates: updates
      ? {
          isEnabled: async () => true,
          check: async () => null,
          install: async () => {},
          ...updates,
        }
      : undefined,
  } as unknown as PlatformAdapter;
}

const state = () => useDesktopUpdateStore.getState();

describe('desktop update store', () => {
  beforeEach(() => {
    desktopUpdateActions.reset();
  });
  afterEach(() => {
    setPlatformForTests(null);
    vi.unstubAllGlobals();
  });

  it('stays out of the way on a platform that cannot update itself', async () => {
    memoryLocalStorage();
    setPlatformForTests(fakePlatform(undefined));
    await desktopUpdateActions.init();
    expect(state().status).toBe('unavailable');
    await desktopUpdateActions.check();
    expect(state().status).toBe('unavailable');
  });

  it('stays out of the way when the build carries no updater configuration, and never asks the server', async () => {
    memoryLocalStorage();
    const check = vi.fn(async () => NEW_VERSION);
    setPlatformForTests(fakePlatform({ isEnabled: async () => false, check }));
    await desktopUpdateActions.init();
    expect(state().status).toBe('unavailable');
    expect(check).not.toHaveBeenCalled();
  });

  it('looks once at start and announces a newer version', async () => {
    const stored = memoryLocalStorage();
    const check = vi.fn(async () => NEW_VERSION);
    setPlatformForTests(fakePlatform({ check }));
    await desktopUpdateActions.init(() => 5_000_000);
    expect(check).toHaveBeenCalledTimes(1);
    expect(state().status).toBe('available');
    expect(state().info?.version).toBe('2.2.0');
    expect(stored.namat_last_update_check).toBe('5000000');
  });

  it('does not look again within a day, nor when the user turned the automatic check off', async () => {
    const recent = memoryLocalStorage({ namat_last_update_check: String(Date.now() - 60_000) });
    const check = vi.fn(async () => NEW_VERSION);
    setPlatformForTests(fakePlatform({ check }));
    await desktopUpdateActions.init();
    expect(check).not.toHaveBeenCalled();
    expect(state().status).toBe('idle');
    expect(recent.namat_last_update_check).toBeDefined();

    desktopUpdateActions.reset();
    memoryLocalStorage({ namat_auto_update_check: '0' });
    await desktopUpdateActions.init();
    expect(check).not.toHaveBeenCalled();
    expect(state().autoCheck).toBe(false);
    expect(state().status).toBe('idle');
  });

  it('keeps a failed start-up check quiet but reports a failed manual one', async () => {
    memoryLocalStorage();
    const check = vi.fn(async () => {
      throw new Error('offline');
    });
    setPlatformForTests(fakePlatform({ check }));
    await desktopUpdateActions.init();
    expect(state().status).toBe('idle');
    expect(state().error).toBeNull();

    await desktopUpdateActions.check();
    expect(state().status).toBe('error');
    expect(state().error).toBe('offline');
    expect(state().installFailed).toBe(false); // a failed look is not an install to retry
  });

  it('says the app is current when nothing newer exists', async () => {
    memoryLocalStorage();
    setPlatformForTests(fakePlatform({ check: async () => null }));
    await desktopUpdateActions.init();
    expect(state().status).toBe('uptodate');
  });

  it('reports download progress and ends in an error when the install fails', async () => {
    memoryLocalStorage();
    const seen: (number | null)[] = [];
    const install = vi.fn(async (onProgress: (d: number, t: number | null) => void) => {
      onProgress(25, 100);
      seen.push(state().percent);
      onProgress(10, null);
      seen.push(state().percent);
      throw 'signature mismatch';
    });
    setPlatformForTests(fakePlatform({ check: async () => NEW_VERSION, install }));
    await desktopUpdateActions.init();
    await desktopUpdateActions.install();
    expect(seen).toEqual([25, null]);
    expect(state().status).toBe('error');
    expect(state().error).toBe('signature mismatch');
    expect(state().installFailed).toBe(true);
  });

  it('tries a failed install again, and keeps offering that while the server cannot be reached', async () => {
    memoryLocalStorage();
    const check = vi.fn(async () => NEW_VERSION);
    const install = vi.fn(async () => {});
    install.mockRejectedValueOnce(new Error('connection lost'));
    setPlatformForTests(fakePlatform({ check, install }));
    await desktopUpdateActions.init();
    await desktopUpdateActions.install();
    expect(state().installFailed).toBe(true);

    check.mockRejectedValueOnce(new Error('offline'));
    await desktopUpdateActions.retryInstall();
    expect(state()).toMatchObject({ status: 'error', error: 'offline', installFailed: true });
    expect(install).toHaveBeenCalledTimes(1);

    await desktopUpdateActions.retryInstall();
    expect(install).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({ status: 'installing', installFailed: false });
  });

  it('does not install unless an update was announced, and not twice at once', async () => {
    memoryLocalStorage();
    const install = vi.fn(async () => {});
    setPlatformForTests(fakePlatform({ check: async () => null, install }));
    await desktopUpdateActions.init();
    await desktopUpdateActions.install();
    expect(install).not.toHaveBeenCalled();

    desktopUpdateActions.reset();
    memoryLocalStorage(); // a fresh device: the first part above already recorded a check
    let release: () => void = () => {};
    const slow = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    setPlatformForTests(fakePlatform({ check: async () => NEW_VERSION, install: slow }));
    await desktopUpdateActions.init();
    const first = desktopUpdateActions.install();
    await desktopUpdateActions.install();
    expect(slow).toHaveBeenCalledTimes(1);
    expect(state().status).toBe('installing');
    release();
    await first;
  });

  it('remembers the automatic-check switch and the dismissed banner', async () => {
    const stored = memoryLocalStorage();
    setPlatformForTests(fakePlatform({ check: async () => NEW_VERSION }));
    await desktopUpdateActions.init();
    desktopUpdateActions.dismissBanner();
    expect(state().bannerDismissed).toBe(true);
    desktopUpdateActions.setAutoCheck(false);
    expect(state().autoCheck).toBe(false);
    expect(stored.namat_auto_update_check).toBe('0');
    await desktopUpdateActions.check();
    expect(state().bannerDismissed).toBe(false); // a new announcement shows the banner again
  });
});
