import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The store reads the browser's storage and window size when it is created, so give it a tiny fake one.
async function freshStore(saved: Record<string, string> = {}, width = 1400) {
  vi.resetModules();
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null, setItem: () => {} });
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('window', { innerWidth: width });
  return import('../../src/state/uiStore');
}

describe('ui store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts from the saved language and view mode, with Arabic and continuous as defaults', async () => {
    const defaults = await freshStore();
    expect(defaults.useUiStore.getState().lang).toBe('ar');
    expect(defaults.useUiStore.getState().pageViewMode).toBe('continuous');

    const saved = await freshStore({ namat_lang: 'en', namat_view_mode: 'two-page' });
    expect(saved.useUiStore.getState().lang).toBe('en');
    expect(saved.useUiStore.getState().pageViewMode).toBe('two-page');

    const legacy = await freshStore({ uts_pdf_lang: 'en', uts_pdf_view_mode: 'single' });
    expect(legacy.useUiStore.getState().lang).toBe('en');
    expect(legacy.useUiStore.getState().pageViewMode).toBe('single');

    const junk = await freshStore({ namat_lang: 'fr', namat_view_mode: 'wide' });
    expect(junk.useUiStore.getState().lang).toBe('ar');
    expect(junk.useUiStore.getState().pageViewMode).toBe('continuous');
  });

  it('opens the thumbnails sidebar only on wide windows', async () => {
    expect((await freshStore({}, 1400)).useUiStore.getState().showThumbnailsSidebar).toBe(true);
    expect((await freshStore({}, 800)).useUiStore.getState().showThumbnailsSidebar).toBe(false);
  });

  it('keeps two problems told at once in one message, and a long one as long as it takes to read', async () => {
    const { useUiStore, showToast } = await freshStore();
    const shown = () => useUiStore.getState().toastMessage;
    showToast('Merged');
    showToast('The signature does not hold', 'problem');
    expect(shown()).toBe('The signature does not hold');
    vi.advanceTimersByTime(50);
    showToast('Changes are not kept', 'problem');
    showToast('Changes are not kept', 'problem');
    expect(shown()).toBe('The signature does not hold. Changes are not kept');
    // One that could be read makes room.
    vi.advanceTimersByTime(1000);
    showToast('No space', 'problem');
    expect(shown()).toBe('No space');
    vi.advanceTimersByTime(6000);
    expect(shown()).toBeNull();
    showToast('x'.repeat(200));
    vi.advanceTimersByTime(11_900);
    expect(shown()).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(shown()).toBeNull();
  });

  it('setters take a value or a function of the previous value, like React setters', async () => {
    const { useUiStore, uiActions } = await freshStore();
    uiActions.setActiveTab('edit');
    expect(useUiStore.getState().activeTab).toBe('edit');
    uiActions.setDarkMode((dark) => !dark);
    uiActions.setDarkMode((dark) => !dark);
    uiActions.setDarkMode((dark) => !dark);
    expect(useUiStore.getState().darkMode).toBe(true);
    uiActions.setLang((l) => (l === 'ar' ? 'en' : 'ar'));
    expect(useUiStore.getState().lang).toBe('en');
  });

  it('a toast disappears after a few seconds, and a newer toast is not cleared by an older timer', async () => {
    const { useUiStore, showToast } = await freshStore();
    showToast('first');
    expect(useUiStore.getState().toastMessage).toBe('first');
    vi.advanceTimersByTime(2000);
    showToast('second');
    vi.advanceTimersByTime(1500); // the first timer fires here and must leave "second" alone
    expect(useUiStore.getState().toastMessage).toBe('second');
    vi.advanceTimersByTime(2000);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });
});
