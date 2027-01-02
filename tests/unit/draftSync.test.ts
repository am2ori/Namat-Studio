/** Unsaved work between "Recent files" (a real IndexedDB) and the native drafts, loss by loss. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftSync, STARTS_KEY } from '../../src/services/draftSync';
import {
  closeRecentFilesDb,
  getAllRecentFiles,
  getRecentFileBytes,
  saveRecentFileRecord,
} from '../../src/services/recentFilesDb';
import type { RecentPdfFileRecord } from '../../src/types/pdf';
import { fakeStore } from './fakeDraftStore';

const entry = (writtenAt: number, more: Partial<RecentPdfFileRecord> = {}): RecentPdfFileRecord => ({
  id: 'ref:1',
  fileName: 'a.pdf',
  desktopFilePath: 'ref:1',
  totalPages: 1,
  lastPage: 1,
  lastOpenedAt: writtenAt,
  writtenAt,
  fileSize: 4,
  hasUnsavedEdits: true,
  ...more,
});
const inDraft = new Uint8Array([9, 9, 9]);
const inEntry = new Uint8Array([1, 1]);

let fake: ReturnType<typeof fakeStore>;
let kept: Map<string, string>;
let unread: ReturnType<typeof vi.fn<() => void>>;

const sync = () =>
  createDraftSync(
    fake.store,
    {
      keep: async (key, value) => void (value === null ? kept.delete(key) : kept.set(key, value)),
      kept: async (key) => kept.get(key) ?? null,
    },
    { noRoom: () => {}, unread }
  );
const draft = (writtenAt: number, more: Partial<RecentPdfFileRecord> = {}, bytes = inDraft) =>
  fake.drafts.set('ref:1', { meta: JSON.stringify(entry(writtenAt, more)), bytes });
const listed = async () => (await getAllRecentFiles()).map((e) => [e.id, e.writtenAt]);

beforeEach(async () => {
  await closeRecentFilesDb();
  globalThis.indexedDB = new IDBFactory();
  fake = fakeStore();
  kept = new Map();
  unread = vi.fn<() => void>();
});
afterEach(() => void vi.restoreAllMocks());

describe('at the start', () => {
  it('the storage of the web view was emptied: the entry is back, and its content is the draft’s', async () => {
    draft(5);
    const drafts = sync();

    await drafts.start();

    expect(await listed()).toEqual([['ref:1', 5]]);
    expect(await getRecentFileBytes('ref:1')).toBeUndefined();
    expect(await drafts.contentOf((await getAllRecentFiles())[0])).toEqual(inDraft);
    expect(fake.drafts.size).toBe(1);
  });

  it('ended between the entry and its draft: the newer entry has the last word', async () => {
    await saveRecentFileRecord(entry(7, { pdfBytes: inEntry, lastPage: 3 }));
    draft(5);
    const drafts = sync();

    await drafts.start();

    expect((await getAllRecentFiles())[0].lastPage).toBe(3);
    expect(await drafts.contentOf((await getAllRecentFiles())[0])).toEqual(inEntry);
    expect(fake.drafts.size).toBe(1);
  });

  it('the list is older than the draft: the draft’s state and content take its place', async () => {
    await saveRecentFileRecord(entry(3, { pdfBytes: inEntry }));
    draft(5, { lastPage: 2 });
    const drafts = sync();

    await drafts.start();

    const [now] = await getAllRecentFiles();
    expect([now.writtenAt, now.lastPage]).toEqual([5, 2]);
    expect(await drafts.contentOf(now)).toEqual(inDraft);
  });

  it('saved, but the draft could not be dropped: it goes now, and nothing old comes back', async () => {
    await saveRecentFileRecord(entry(7, { hasUnsavedEdits: false }));
    draft(5);

    await sync().start();

    expect((await getAllRecentFiles())[0].hasUnsavedEdits).toBe(false);
    expect(fake.drafts.size).toBe(0);
  });

  it('the entry was written as saved before it had its content back: it gets it, then the draft goes', async () => {
    await saveRecentFileRecord(entry(6, { hasUnsavedEdits: false, contentInDraft: true, draftContent: 'c' }));
    draft(5, { contentInDraft: true, draftContent: 'c' });

    await sync().start();

    expect(await getRecentFileBytes('ref:1')).toEqual(inDraft);
    expect(fake.drafts.size).toBe(0);
  });

  it('and where it cannot be given back, the draft stays and still opens', async () => {
    await saveRecentFileRecord(entry(6, { hasUnsavedEdits: false, contentInDraft: true, draftContent: 'c' }));
    draft(5, { contentInDraft: true, draftContent: 'c' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
      if (this.name === 'recent_blobs') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    });

    const drafts = sync();
    await drafts.start();

    expect(fake.drafts.size).toBe(1);
    const [now] = await getAllRecentFiles();
    expect(await drafts.contentOf(now)).toEqual(inDraft);
  });

  it('a draft that says nothing readable stays where it is', async () => {
    fake.drafts.set('x', { meta: 'not json', bytes: inDraft });

    await sync().start();

    expect(await listed()).toEqual([]);
    expect(fake.drafts.size).toBe(1);
  });

  it('the drafts cannot be read: it is said, and nothing of them is dropped afterwards', async () => {
    draft(5);
    fake.state.unlisted = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const drafts = sync();

    await drafts.start();
    fake.state.unlisted = false;
    await drafts.write({
      id: 'ref:1',
      fileName: 'a.pdf',
      unsaved: false,
      locked: false,
      tooLarge: false,
      meta: {},
      version: 1,
      read: async () => inEntry,
    });

    expect(unread).toHaveBeenCalledTimes(1);
    expect(fake.drafts.size).toBe(1);
  });

  it('two starts ended while reading them: the third goes on without, the fourth tries again', async () => {
    draft(5);
    kept.set(STARTS_KEY, '2');

    await sync().start();
    expect(unread).toHaveBeenCalledTimes(1);
    expect(await listed()).toEqual([]);
    expect(fake.drafts.size).toBe(1);

    await sync().start();
    expect(await listed()).toEqual([['ref:1', 5]]);
    expect(kept.has(STARTS_KEY)).toBe(false);
  });
});

describe('the content of an entry', () => {
  it('is the draft’s where the entry gave its copy up for that very content, whatever is beside it', async () => {
    await saveRecentFileRecord(
      entry(7, { pdfBytes: undefined, contentInDraft: true, draftContent: '3-abc' })
    );
    draft(5, { draftContent: '3-abc' });

    expect(await sync().contentOf((await getAllRecentFiles())[0])).toEqual(inDraft);
  });

  it('is not an older draft’s that holds another content than the entry gave up', async () => {
    await saveRecentFileRecord(
      entry(7, { pdfBytes: undefined, contentInDraft: true, draftContent: '3-new' })
    );
    draft(5, { draftContent: '3-old' });

    expect(await sync().contentOf((await getAllRecentFiles())[0])).toBeUndefined();
  });

  it('is not taken from a draft that is older than the entry', async () => {
    await saveRecentFileRecord(entry(7));
    draft(5);

    expect(await sync().contentOf((await getAllRecentFiles())[0])).toBeUndefined();
  });

  it('is not taken from a draft for an entry without unsaved edits', async () => {
    await saveRecentFileRecord(entry(5, { hasUnsavedEdits: false }));
    draft(5);

    expect(await sync().contentOf((await getAllRecentFiles())[0])).toBeUndefined();
  });
});
