import { describe, expect, it } from 'vitest';
import type { DesktopUpdateStatus } from '../../src/state/desktopUpdateStore';
import { versionStanding } from '../../src/services/versionStanding';

const standing = (status: DesktopUpdateStatus, newerVersion?: string, webUpdateReady = false) =>
  versionStanding({ status, newerVersion, webUpdateReady });

describe('versionStanding', () => {
  it('says "latest" only after the update server confirmed it', () => {
    expect(standing('uptodate')).toBe('latest');
    for (const status of ['unavailable', 'idle', 'checking', 'error', 'installing'] as const) {
      expect(standing(status)).toBe('unverified');
    }
  });

  it('keeps saying "outdated" once a newer version is known, whatever happens to the download', () => {
    for (const status of ['available', 'installing', 'checking', 'error'] as const) {
      expect(standing(status, '9.9.9')).toBe('outdated');
    }
  });

  it('counts a waiting web version as newer', () => {
    expect(standing('unavailable', undefined, true)).toBe('outdated');
  });
});
