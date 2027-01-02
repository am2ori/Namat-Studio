import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_RECENT_FILES,
  clearAllRecentFiles,
  closeRecentFilesDb,
  getAllRecentFiles,
  getRecentFileBytes,
  giveContentToDraft,
  removeRecentFileRecord,
  requestPersistentStorage,
  resetPersistentStorageRequest,
  saveRecentFileRecord,
  updateRecentFileMeta,
} from '../../src/services/recentFilesDb';
import type { RecentPdfFileRecord } from '../../src/types/pdf';

function record(id: string, extra: Partial<RecentPdfFileRecord> = {}): RecentPdfFileRecord {
  return {
    id,
    fileName: `${id}.pdf`,
    totalPages: 10,
    lastPage: 1,
    lastOpenedAt: 1,
    fileSize: 4,
    pdfBytes: new Uint8Array([37, 80, 68, 70]),
    ...extra,
  };
}

beforeEach(async () => {
  await closeRecentFilesDb();
  globalThis.indexedDB = new IDBFactory(); // a brand-new empty database for every test
});

describe('recent files storage', () => {
  it('lists files without their bytes and reads the bytes on demand', async () => {
    await saveRecentFileRecord(record('a', { pdfBytes: new Uint8Array([1, 2, 3, 4]) }));
    const list = await getAllRecentFiles();
    expect(list).toHaveLength(1);
    expect(list[0]).not.toHaveProperty('pdfBytes');
    expect(list[0].fileName).toBe('a.pdf');
    expect(Array.from((await getRecentFileBytes('a'))!)).toEqual([1, 2, 3, 4]);
    expect(await getRecentFileBytes('missing')).toBeUndefined();
  });

  it('sorts the newest first', async () => {
    await saveRecentFileRecord(record('old', { lastOpenedAt: 100 }));
    await saveRecentFileRecord(record('new', { lastOpenedAt: 200 }));
    expect((await getAllRecentFiles()).map((r) => r.id)).toEqual(['new', 'old']);
  });

  it('gives the content of a file to its draft: the light record stays and says so', async () => {
    await saveRecentFileRecord(record('a', { hasUnsavedEdits: true }));

    await giveContentToDraft('a', '4-abc');
    await giveContentToDraft('nobody', '4-abc');

    expect(await getRecentFileBytes('a')).toBeUndefined();
    const [entry, ...others] = await getAllRecentFiles();
    expect(others).toEqual([]);
    expect([entry.id, entry.contentInDraft, entry.draftContent, entry.hasUnsavedEdits]).toEqual([
      'a',
      true,
      '4-abc',
      true,
    ]);
  });

  it('keeps the content of an entry without unsaved edits: no draft would hold on to it', async () => {
    await saveRecentFileRecord(record('a', { hasUnsavedEdits: false }));

    expect(await giveContentToDraft('a', '4-abc')).toBe(false);

    expect(await getRecentFileBytes('a')).toHaveLength(4);
    expect((await getAllRecentFiles())[0].contentInDraft).toBeUndefined();
  });

  it('updating the light record never touches the stored PDF bytes', async () => {
    await saveRecentFileRecord(record('a', { pdfBytes: new Uint8Array([9, 9, 9, 9]) }));
    await updateRecentFileMeta('a', { lastPage: 7, lastOpenedAt: 500 });
    const [meta] = await getAllRecentFiles();
    expect(meta.lastPage).toBe(7);
    expect(meta.fileName).toBe('a.pdf');
    expect(Array.from((await getRecentFileBytes('a'))!)).toEqual([9, 9, 9, 9]);
  });

  it('ignores an update for a file that is not stored', async () => {
    await updateRecentFileMeta('ghost', { lastPage: 3 });
    expect(await getAllRecentFiles()).toEqual([]);
  });

  it(`keeps only the ${MAX_RECENT_FILES} newest files, bytes included`, async () => {
    for (let i = 0; i < MAX_RECENT_FILES + 4; i++) {
      await saveRecentFileRecord(record(`f${i}`, { lastOpenedAt: i + 1 }));
    }
    const list = await getAllRecentFiles();
    expect(list).toHaveLength(MAX_RECENT_FILES);
    expect(list[0].id).toBe(`f${MAX_RECENT_FILES + 3}`);
    expect(await getRecentFileBytes('f0')).toBeUndefined(); // pruned together with its record
    expect(await getRecentFileBytes('f3')).toBeUndefined();
    expect(await getRecentFileBytes('f4')).toBeDefined();
  });

  it('never lets go of a file with unsaved edits to make room', async () => {
    await saveRecentFileRecord(record('unsaved', { lastOpenedAt: 1, hasUnsavedEdits: true }));
    for (let i = 0; i < MAX_RECENT_FILES + 4; i++) {
      await saveRecentFileRecord(record(`f${i}`, { lastOpenedAt: i + 2 }));
    }
    const ids = (await getAllRecentFiles()).map((r) => r.id);
    expect(ids).toHaveLength(MAX_RECENT_FILES);
    expect(ids).toContain('unsaved');
    expect(await getRecentFileBytes('unsaved')).toBeDefined();

    // Saved, or not wanted any more: it leaves like every other.
    await updateRecentFileMeta('unsaved', { hasUnsavedEdits: false });
    await saveRecentFileRecord(record('one more', { lastOpenedAt: 100 }));
    expect((await getAllRecentFiles()).map((r) => r.id)).not.toContain('unsaved');
  });

  it('removes one file or all files from both stores', async () => {
    await saveRecentFileRecord(record('a'));
    await saveRecentFileRecord(record('b'));
    await removeRecentFileRecord('a');
    expect((await getAllRecentFiles()).map((r) => r.id)).toEqual(['b']);
    expect(await getRecentFileBytes('a')).toBeUndefined();
    await clearAllRecentFiles();
    expect(await getAllRecentFiles()).toEqual([]);
    expect(await getRecentFileBytes('b')).toBeUndefined();
  });

  it('migrates a v1 database (one store, bytes inline) without losing anything', async () => {
    // Build the database exactly as v1 of the app created it.
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('uts_pdf_studio_db', 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('recent_files', { keyPath: 'id' });
        store.createIndex('lastOpenedAt', 'lastOpenedAt', { unique: false });
        store.put(
          record('legacy-1', { lastOpenedAt: 10, lastPage: 4, pdfBytes: new Uint8Array([5, 6, 7, 8]) })
        );
        store.put(record('legacy-2', { lastOpenedAt: 20, annotations: [], formFields: [] }));
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => reject(req.error);
    });

    const list = await getAllRecentFiles(); // opening triggers the v1 -> v2 upgrade
    expect(list.map((r) => r.id)).toEqual(['legacy-2', 'legacy-1']);
    expect(list[1].lastPage).toBe(4);
    expect(list[0]).not.toHaveProperty('pdfBytes');
    expect(Array.from((await getRecentFileBytes('legacy-1'))!)).toEqual([5, 6, 7, 8]);

    await closeRecentFilesDb();
    const stores = await new Promise<string[]>((resolve) => {
      const req = indexedDB.open('uts_pdf_studio_db');
      req.onsuccess = () => {
        const names = Array.from(req.result.objectStoreNames);
        req.result.close();
        resolve(names);
      };
    });
    expect(stores.sort()).toEqual(['recent_blobs', 'recent_meta']);
  });
});

describe('persistent storage request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetPersistentStorageRequest();
  });

  it('asks the browser once to keep the data, and reports whether it was granted', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist, persisted: async () => false } });
    expect(await requestPersistentStorage()).toBe(true);
    expect(await requestPersistentStorage()).toBe(false); // already asked in this page load
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('does not ask again when storage is already persistent', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist, persisted: async () => true } });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('is harmless where the API is missing or throws', async () => {
    vi.stubGlobal('navigator', {});
    expect(await requestPersistentStorage()).toBe(false);
    resetPersistentStorageRequest();
    vi.stubGlobal('navigator', {
      storage: {
        persist: async () => {
          throw new Error('denied');
        },
      },
    });
    expect(await requestPersistentStorage()).toBe(false);
  });
});

describe('what the storage holds', () => {
  const stored = (id: string) =>
    new Promise<unknown>((resolve) => {
      const open = indexedDB.open('uts_pdf_studio_db');
      open.onsuccess = () => {
        const get = open.result.transaction('recent_blobs').objectStore('recent_blobs').get(id);
        get.onsuccess = () => {
          open.result.close();
          resolve((get.result as { pdfBytes: unknown } | undefined)?.pdfBytes);
        };
      };
    });

  const inChromium = () => vi.stubGlobal('navigator', { userAgentData: { brands: [{ brand: 'Chromium' }] } });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps an array where blobs are not proved to stay readable', async () => {
    await saveRecentFileRecord(record('a'));
    expect(await stored('a')).toBeInstanceOf(Uint8Array);
  });

  it('keeps the content as a blob in Chromium, and still opens what is kept as an array', async () => {
    inChromium();
    await saveRecentFileRecord(record('a', { pdfBytes: new Uint8Array([1, 2, 3]) }));
    expect(await stored('a')).toBeInstanceOf(Blob);
    await new Promise<void>((resolve) => {
      const open = indexedDB.open('uts_pdf_studio_db');
      open.onsuccess = () => {
        const tx = open.result.transaction('recent_blobs', 'readwrite');
        tx.objectStore('recent_blobs').put({ id: 'old', pdfBytes: new Uint8Array([4, 5]) });
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });
    expect(Array.from((await getRecentFileBytes('a'))!)).toEqual([1, 2, 3]);
    expect(Array.from((await getRecentFileBytes('old'))!)).toEqual([4, 5]);
  });

  const put = (id: string, value: object) =>
    new Promise<void>((resolve) => {
      const open = indexedDB.open('uts_pdf_studio_db');
      open.onsuccess = () => {
        const tx = open.result.transaction('recent_blobs', 'readwrite');
        tx.objectStore('recent_blobs').put({ id, ...value });
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
      };
    });

  it('says when a content is there but is not what was kept: that is not the same as none', async () => {
    await saveRecentFileRecord(record('a'));
    await put('a', { pdfBytes: new Uint8Array([1]), length: 4 });
    await expect(getRecentFileBytes('a')).rejects.toThrow('cannot be read');
    await put('a', { pdfBytes: new Blob([]), length: 4 });
    await expect(getRecentFileBytes('a')).rejects.toThrow('cannot be read');
  });

  it('keeps no copy for an entry without content, also where there was one', async () => {
    await saveRecentFileRecord(record('a'));
    await saveRecentFileRecord(record('a', { pdfBytes: undefined, lastPage: 3 }));
    expect(await stored('a')).toBeUndefined();
    expect(await getRecentFileBytes('a')).toBeUndefined();
    expect((await getAllRecentFiles())[0]).toMatchObject({ id: 'a', lastPage: 3 });
  });
});
