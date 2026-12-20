/**
 * Small settings for the desktop app's update check, kept in this device's local storage:
 * whether to look for updates by itself, and when it last did.
 */

/** The part of `Storage` this module needs, so tests can pass a plain object. */
export interface UpdatePrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const AUTO_KEY = 'namat_auto_update_check';
const LAST_KEY = 'namat_last_update_check';

/** The app looks for an update on start at most once a day. */
export const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

function defaultStorage(): UpdatePrefsStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage blocked by the browser or webview
  }
}

/** On unless the user turned it off. */
export function loadAutoCheck(storage: UpdatePrefsStorage | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(AUTO_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveAutoCheck(on: boolean, storage: UpdatePrefsStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(AUTO_KEY, on ? '1' : '0');
  } catch {
    // Not being able to remember the choice must never break the app.
  }
}

export function loadLastCheck(storage: UpdatePrefsStorage | null = defaultStorage()): number | null {
  try {
    const value = Number(storage?.getItem(LAST_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function saveLastCheck(at: number, storage: UpdatePrefsStorage | null = defaultStorage()): void {
  try {
    storage?.setItem(LAST_KEY, String(at));
  } catch {
    // ignore, see saveAutoCheck
  }
}

/** True when it is time to look for an update by itself (never checked, or over a day ago, or the clock moved back). */
export function isAutoCheckDue(lastCheck: number | null, now: number): boolean {
  if (lastCheck === null) return true;
  if (lastCheck > now) return true;
  return now - lastCheck >= AUTO_CHECK_INTERVAL_MS;
}

/** Whole percent 0-100, or `null` when the size is unknown. */
export function downloadPercent(downloaded: number, total: number | null): number | null {
  if (total === null || !Number.isFinite(total) || total <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((downloaded / total) * 100)));
}
