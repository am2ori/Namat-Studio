import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  initialUiValues,
  resetUiStore,
  setUi,
  showToast,
  startUiPersistence,
  useUiStore,
} from '../../src/state/uiStore';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

function fakeRoot() {
  const attrs = new Map<string, string>();
  return { dir: '', lang: '', setAttribute: (k: string, v: string) => void attrs.set(k, v), attrs } as unknown as HTMLElement & {
    attrs: Map<string, string>;
  };
}

describe('ui store', () => {
  beforeEach(() => resetUiStore(fakeStorage()));
  afterEach(() => vi.useRealTimers());

  it('starts with the saved language and view mode, and falls back to the defaults', () => {
    expect(initialUiValues(fakeStorage({ uts_pdf_lang: 'en', uts_pdf_view_mode: 'two-page' }))).toMatchObject({
      lang: 'en',
      pageViewMode: 'two-page',
    });
    expect(initialUiValues(fakeStorage({ uts_pdf_lang: 'xx', uts_pdf_view_mode: 'bogus' }))).toMatchObject({
      lang: 'ar',
      pageViewMode: 'continuous',
    });
    expect(initialUiValues(undefined)).toMatchObject({ lang: 'ar', pageViewMode: 'continuous' });
  });

  it('setters take a value or a function, like useState', () => {
    setUi.activeTool('rect');
    expect(useUiStore.getState().activeTool).toBe('rect');
    setUi.lang((prev) => (prev === 'ar' ? 'en' : 'ar'));
    expect(useUiStore.getState().lang).toBe('en');
    setUi.lang((prev) => (prev === 'ar' ? 'en' : 'ar'));
    expect(useUiStore.getState().lang).toBe('ar');
  });

  it('does not notify anyone when a value is set to what it already is', () => {
    const listener = vi.fn();
    const stop = useUiStore.subscribe(listener);
    setUi.darkMode(false);
    setUi.isExporting(false);
    expect(listener).not.toHaveBeenCalled();
    setUi.darkMode(true);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a component selecting one value is not told about another', () => {
    const seen = vi.fn();
    const stop = useUiStore.subscribe((state, prev) => {
      if (state.isFullscreen !== prev.isFullscreen) seen();
    });
    setUi.darkMode(true);
    setUi.activeTab('edit');
    expect(seen).not.toHaveBeenCalled();
    setUi.isFullscreen(true);
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
  });

  it('a toast disappears after a few seconds, and a newer one is not cut short by an older timer', () => {
    vi.useFakeTimers();
    showToast('first');
    expect(useUiStore.getState().toastMessage).toBe('first');
    vi.advanceTimersByTime(2000);
    showToast('second');
    vi.advanceTimersByTime(2000); // the first one's time is over, the second one's is not
    expect(useUiStore.getState().toastMessage).toBe('second');
    vi.advanceTimersByTime(1500);
    expect(useUiStore.getState().toastMessage).toBeNull();
  });

  it('saves the language and view mode, and puts the language direction on the page', () => {
    const storage = fakeStorage();
    const root = fakeRoot();
    const stop = startUiPersistence(storage, root);
    expect(storage.data.get('uts_pdf_lang')).toBe('ar');
    expect(root.dir).toBe('rtl');
    expect(root.lang).toBe('ar');
    expect(root.attrs.get('translate')).toBe('no');

    setUi.lang('en');
    expect(storage.data.get('uts_pdf_lang')).toBe('en');
    expect(root.dir).toBe('ltr');
    expect(root.lang).toBe('en');

    setUi.pageViewMode('single');
    expect(storage.data.get('uts_pdf_view_mode')).toBe('single');

    stop();
    setUi.lang('ar');
    expect(storage.data.get('uts_pdf_lang')).toBe('en'); // stopped: nothing more is written
  });
});
