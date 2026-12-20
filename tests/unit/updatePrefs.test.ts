import { describe, expect, it } from 'vitest';
import {
  AUTO_CHECK_INTERVAL_MS,
  downloadPercent,
  isAutoCheckDue,
  loadAutoCheck,
  loadLastCheck,
  saveAutoCheck,
  saveLastCheck,
  type UpdatePrefsStorage,
} from '../../src/services/updatePrefs';

function memoryStorage(
  initial: Record<string, string> = {}
): UpdatePrefsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => void (data[key] = value),
  };
}

const throwing: UpdatePrefsStorage = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('update preferences', () => {
  it('looks for updates by default and only stops when the user said so', () => {
    expect(loadAutoCheck(memoryStorage())).toBe(true);
    const storage = memoryStorage();
    saveAutoCheck(false, storage);
    expect(loadAutoCheck(storage)).toBe(false);
    saveAutoCheck(true, storage);
    expect(loadAutoCheck(storage)).toBe(true);
  });

  it('remembers when it last looked, and ignores junk', () => {
    const storage = memoryStorage();
    expect(loadLastCheck(storage)).toBeNull();
    saveLastCheck(1_700_000_000_000, storage);
    expect(loadLastCheck(storage)).toBe(1_700_000_000_000);
    expect(loadLastCheck(memoryStorage({ namat_last_update_check: 'abc' }))).toBeNull();
    expect(loadLastCheck(memoryStorage({ namat_last_update_check: '-5' }))).toBeNull();
  });

  it('survives storage that is missing or blocked', () => {
    expect(loadAutoCheck(null)).toBe(true);
    expect(loadLastCheck(null)).toBeNull();
    expect(() => saveAutoCheck(false, null)).not.toThrow();
    expect(() => saveLastCheck(1, null)).not.toThrow();
    expect(loadAutoCheck(throwing)).toBe(true);
    expect(loadLastCheck(throwing)).toBeNull();
    expect(() => saveAutoCheck(false, throwing)).not.toThrow();
    expect(() => saveLastCheck(1, throwing)).not.toThrow();
  });

  it('is due when never checked, after a day, or when the clock went backwards', () => {
    const now = 10 * AUTO_CHECK_INTERVAL_MS;
    expect(isAutoCheckDue(null, now)).toBe(true);
    expect(isAutoCheckDue(now - AUTO_CHECK_INTERVAL_MS + 1, now)).toBe(false);
    expect(isAutoCheckDue(now - AUTO_CHECK_INTERVAL_MS, now)).toBe(true);
    expect(isAutoCheckDue(now + 1, now)).toBe(true);
  });

  it('turns a download into a whole percent, or null when the size is unknown', () => {
    expect(downloadPercent(0, 200)).toBe(0);
    expect(downloadPercent(50, 200)).toBe(25);
    expect(downloadPercent(333, 1000)).toBe(33);
    expect(downloadPercent(500, 100)).toBe(100);
    expect(downloadPercent(10, null)).toBeNull();
    expect(downloadPercent(10, 0)).toBeNull();
    expect(downloadPercent(-5, 100)).toBe(0);
  });
});
