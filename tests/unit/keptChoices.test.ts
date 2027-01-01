import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The store reads the browser's storage when it is created: a tiny fake one, before it is loaded.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
  clear: () => stored.clear(),
});
vi.stubGlobal('navigator', { onLine: true, language: 'ar' });
vi.stubGlobal('window', { innerWidth: 390 });
const { chooseLook, keepChoices } = await import('../../src/mobile/keptChoices');
const { uiActions, useUiStore } = await import('../../src/state/uiStore');

const app = (kept: Record<string, string> = {}) => {
  const store = new Map(Object.entries(kept));
  return {
    store,
    keep: vi.fn(async (key: string, value: string | null) => {
      if (value === null) store.delete(key);
      else store.set(key, value);
    }),
    kept: vi.fn(async (key: string) => store.get(key) ?? null),
  };
};
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('choices kept by the app', () => {
  let stop = () => {};
  beforeEach(() => {
    localStorage.clear();
    useUiStore.setState({ darkMode: false, lang: 'ar', pageViewMode: 'continuous' });
  });
  afterEach(() => stop());

  it('takes what was kept over what the page starts with', async () => {
    const shell = app({ namat_mobile_theme: 'dark', namat_lang: 'en', namat_view_mode: 'single' });
    stop = keepChoices(shell);
    await settled();
    expect(useUiStore.getState()).toMatchObject({ darkMode: true, lang: 'en', pageViewMode: 'single' });
  });

  it('leaves the start as it is, and keeps nothing, where nothing was chosen', async () => {
    const shell = app();
    stop = keepChoices(shell);
    await settled();
    expect(useUiStore.getState()).toMatchObject({ darkMode: false, lang: 'ar' });
    expect(shell.keep).not.toHaveBeenCalled();
  });

  it('keeps nothing at a first start, though the page has written its view mode by then', async () => {
    localStorage.setItem('namat_view_mode', 'continuous'); // what the page writes at every start
    const shell = app();
    stop = keepChoices(shell);
    await settled();
    expect(shell.keep).not.toHaveBeenCalled();
  });

  it('takes over a choice that only the page had', async () => {
    localStorage.setItem('namat_mobile_theme', 'dark');
    const shell = app();
    stop = keepChoices(shell);
    await settled();
    expect(shell.store.get('namat_mobile_theme')).toBe('dark');
  });

  it('keeps each change at once', () => {
    const shell = app();
    stop = keepChoices(shell);
    uiActions.setDarkMode(true);
    uiActions.setPageViewMode('single');
    expect(shell.keep).toHaveBeenCalledWith('namat_mobile_theme', 'dark');
    expect(shell.keep).toHaveBeenCalledWith('namat_view_mode', 'single');
  });

  it('keeps a press on the look that is already shown, in the page and by the app', () => {
    const shell = app();
    stop = keepChoices(shell);
    chooseLook(false);
    expect(shell.keep).toHaveBeenCalledWith('namat_mobile_theme', 'light');
    expect(localStorage.getItem('namat_mobile_theme')).toBe('light');
  });

  it('does not put an older look over a press that changed nothing', async () => {
    const shell = app({ namat_mobile_theme: 'dark' });
    stop = keepChoices(shell);
    chooseLook(false);
    await settled();
    expect(useUiStore.getState().darkMode).toBe(false);
    expect(shell.store.get('namat_mobile_theme')).toBe('light');
  });

  it('goes on with the page when the app cannot say', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shell = app();
    shell.kept.mockRejectedValue(new Error('no'));
    stop = keepChoices(shell);
    await settled();
    expect(useUiStore.getState().darkMode).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not put an older choice over one made before the answer came', async () => {
    const shell = app({ namat_mobile_theme: 'light' });
    useUiStore.setState({ darkMode: false });
    stop = keepChoices(shell);
    uiActions.setDarkMode(true);
    await settled();
    expect(useUiStore.getState().darkMode).toBe(true);
    expect(shell.store.get('namat_mobile_theme')).toBe('dark');
  });
});
