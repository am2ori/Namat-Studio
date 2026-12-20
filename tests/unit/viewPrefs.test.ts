import { describe, expect, it } from 'vitest';
import {
  MAX_VIEW_PREFS,
  clearViewPrefs,
  loadViewPrefs,
  removeViewPrefs,
  sanitizePrefs,
  saveViewPrefs,
  type FileViewPrefs,
  type PrefsStorage,
} from '../../src/services/viewPrefs';

function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

const prefs = (patch: Partial<FileViewPrefs> = {}): FileViewPrefs => ({
  viewMode: 'continuous',
  zoomMode: 'width',
  scale: 1,
  ...patch,
});

describe('view preferences per file', () => {
  it('remembers the layout and zoom of each file separately', () => {
    const storage = fakeStorage();
    saveViewPrefs('a', prefs({ viewMode: 'single', zoomMode: 'page' }), storage);
    saveViewPrefs('b', prefs({ viewMode: 'two-page', zoomMode: 'custom', scale: 1.8 }), storage);
    expect(loadViewPrefs('a', storage)).toEqual(prefs({ viewMode: 'single', zoomMode: 'page' }));
    expect(loadViewPrefs('b', storage)).toEqual(
      prefs({ viewMode: 'two-page', zoomMode: 'custom', scale: 1.8 })
    );
    expect(loadViewPrefs('never-opened', storage)).toBeNull();
  });

  it('saving again replaces the file entry instead of adding a second one', () => {
    const storage = fakeStorage();
    saveViewPrefs('a', prefs({ zoomMode: 'width' }), storage);
    saveViewPrefs('a', prefs({ zoomMode: 'custom', scale: 2 }), storage);
    expect(loadViewPrefs('a', storage)).toEqual(prefs({ zoomMode: 'custom', scale: 2 }));
    expect(JSON.parse(storage.data['namat_view_prefs']) as unknown[]).toHaveLength(1);
  });

  it('keeps only the most recently saved files', () => {
    const storage = fakeStorage();
    for (let i = 0; i < MAX_VIEW_PREFS + 5; i++) saveViewPrefs(`file${i}`, prefs(), storage);
    expect(loadViewPrefs('file0', storage)).toBeNull();
    expect(loadViewPrefs('file4', storage)).toBeNull();
    expect(loadViewPrefs('file5', storage)).not.toBeNull();
    expect(loadViewPrefs(`file${MAX_VIEW_PREFS + 4}`, storage)).not.toBeNull();
    // saving an old file again makes it the newest, so it survives the next pruning
    saveViewPrefs('file5', prefs({ zoomMode: 'page' }), storage);
    saveViewPrefs('another', prefs(), storage);
    expect(loadViewPrefs('file5', storage)?.zoomMode).toBe('page');
    expect(loadViewPrefs('file6', storage)).toBeNull();
  });

  it('forgets one file or all files', () => {
    const storage = fakeStorage();
    saveViewPrefs('a', prefs(), storage);
    saveViewPrefs('b', prefs(), storage);
    removeViewPrefs('a', storage);
    expect(loadViewPrefs('a', storage)).toBeNull();
    expect(loadViewPrefs('b', storage)).not.toBeNull();
    clearViewPrefs(storage);
    expect(loadViewPrefs('b', storage)).toBeNull();
    expect(storage.data).toEqual({});
  });

  it('clamps the scale and rejects unknown modes', () => {
    expect(sanitizePrefs(prefs({ scale: 99 }))?.scale).toBe(2.6);
    expect(sanitizePrefs(prefs({ scale: 0.01 }))?.scale).toBe(0.35);
    expect(sanitizePrefs(prefs({ scale: Number.NaN }))?.scale).toBe(1);
    expect(sanitizePrefs({ viewMode: 'carousel', zoomMode: 'width', scale: 1 })).toBeNull();
    expect(sanitizePrefs({ viewMode: 'single', zoomMode: 'huge', scale: 1 })).toBeNull();
    expect(sanitizePrefs(null)).toBeNull();
    expect(sanitizePrefs('single')).toBeNull();
  });

  it('survives damaged storage, missing storage and blocked writes', () => {
    expect(loadViewPrefs('a', fakeStorage({ namat_view_prefs: '{not json' }))).toBeNull();
    expect(loadViewPrefs('a', fakeStorage({ namat_view_prefs: '{"a":1}' }))).toBeNull();
    // one bad entry does not hide the good ones
    const mixed = fakeStorage({
      namat_view_prefs: JSON.stringify([
        { id: 'bad', viewMode: 'x', zoomMode: 'width', scale: 1 },
        { id: 'good', ...prefs({ zoomMode: 'page' }) },
      ]),
    });
    expect(loadViewPrefs('good', mixed)?.zoomMode).toBe('page');
    expect(loadViewPrefs('bad', mixed)).toBeNull();
    expect(() => saveViewPrefs('a', prefs(), null)).not.toThrow();
    expect(loadViewPrefs('a', null)).toBeNull();
    const blocked: PrefsStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    expect(() => saveViewPrefs('a', prefs(), blocked)).not.toThrow();
  });

  it('ignores an empty file id', () => {
    const storage = fakeStorage();
    saveViewPrefs('', prefs(), storage);
    expect(storage.data).toEqual({});
    expect(loadViewPrefs('', storage)).toBeNull();
  });
});
