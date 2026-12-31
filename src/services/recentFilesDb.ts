import { keepsBlobs } from './pdfContent';
import { RecentPdfFileMeta, RecentPdfFileRecord } from '../types/pdf';

/**
 * "Recent files" storage (IndexedDB).
 *
 * v2 keeps the light data (name, page count, last page, thumbnail, edits...) apart from the heavy
 * data (the PDF bytes):
 *   - `recent_meta`  : listed on the start screen, small
 *   - `recent_blobs` : the PDF bytes, read only when a file is actually reopened
 * so the start screen never loads 16 PDFs into memory, and moving between pages only rewrites the
 * small record. v1 stored everything in one `recent_files` store; it is migrated on upgrade.
 */
const DB_NAME = 'uts_pdf_studio_db';
const DB_VERSION = 2;
const META_STORE = 'recent_meta';
const BLOB_STORE = 'recent_blobs';
const LEGACY_STORE = 'recent_files';
export const MAX_RECENT_FILES = 16;

let dbPromise: Promise<IDBDatabase> | null = null;

function openRecentDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction!;
      const meta = db.objectStoreNames.contains(META_STORE)
        ? tx.objectStore(META_STORE)
        : db.createObjectStore(META_STORE, { keyPath: 'id' });
      const blobs = db.objectStoreNames.contains(BLOB_STORE)
        ? tx.objectStore(BLOB_STORE)
        : db.createObjectStore(BLOB_STORE, { keyPath: 'id' });

      // v1 -> v2: split every old record in two. Runs inside the upgrade transaction, so if anything
      // fails the whole upgrade is rolled back and the old data stays untouched.
      if (db.objectStoreNames.contains(LEGACY_STORE)) {
        const cursorReq = tx.objectStore(LEGACY_STORE).openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            const { pdfBytes, ...rest } = cursor.value as RecentPdfFileRecord;
            meta.put(rest);
            blobs.put({ id: rest.id, pdfBytes });
            cursor.continue();
          } else {
            db.deleteObjectStore(LEGACY_STORE);
          }
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrading the database must not be blocked by this connection.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

let persistRequested = false;

/**
 * Asks the browser not to evict this site's storage when the disk runs low (the PDFs in "Recent files" and
 * their unsaved edits live there). Asked once per page load, after the first file is stored; browsers decide
 * on their own whether to grant it, and some ask the user. Returns whether storage is persistent.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (persistRequested) return false;
  persistRequested = true;
  try {
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (!storage?.persist) return false;
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

/** For tests: lets `requestPersistentStorage` ask again. */
export function resetPersistentStorageRequest(): void {
  persistRequested = false;
}

/** Closes the shared connection (used by tests and before deleting the database). */
export async function closeRecentFilesDb(): Promise<void> {
  if (!dbPromise) return;
  const pending = dbPromise;
  dbPromise = null;
  try {
    (await pending).close();
  } catch {
    // never opened
  }
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function toMeta(record: RecentPdfFileRecord): RecentPdfFileMeta {
  const { pdfBytes: _pdfBytes, ...meta } = record;
  void _pdfBytes;
  return meta;
}

/** The list for the start screen: newest first, without any PDF bytes. */
export async function getAllRecentFiles(): Promise<RecentPdfFileMeta[]> {
  try {
    const db = await openRecentDb();
    return await new Promise<RecentPdfFileMeta[]>((resolve, reject) => {
      const req = db.transaction(META_STORE, 'readonly').objectStore(META_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as RecentPdfFileMeta[]) || [];
        list.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

/** A content is stored but cannot be given back as it was: not the same as none. */
export class UnreadableContentError extends Error {
  readonly reason: unknown;
  constructor(reason?: unknown) {
    super('The kept content of this file cannot be read');
    this.name = 'UnreadableContentError';
    this.reason = reason;
  }
}

/**
 * The PDF bytes of one recent file, or undefined when the entry holds none. Rejects when there is a content that cannot
 * be read. Entries of older versions, and of engines without blobs, hold an array.
 */
export async function getRecentFileBytes(id: string): Promise<Uint8Array | undefined> {
  let kept: { pdfBytes?: Uint8Array | Blob; length?: number } | undefined;
  try {
    const db = await openRecentDb();
    kept = await new Promise((resolve, reject) => {
      const req = db.transaction(BLOB_STORE, 'readonly').objectStore(BLOB_STORE).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    throw new UnreadableContentError(err);
  }
  const stored = kept?.pdfBytes;
  if (stored === undefined) return undefined;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(stored instanceof Blob ? await stored.arrayBuffer() : stored);
  } catch (err) {
    throw new UnreadableContentError(err);
  }
  if (kept?.length !== undefined && bytes.length !== kept.length) throw new UnreadableContentError();
  return bytes;
}

/**
 * Stores a file (when it is opened, or when its bytes change) and prunes the oldest saved ones. The bytes go in as a
 * blob where that is safe (see `keepsBlobs`). A record without bytes keeps none: an earlier copy goes. False when
 * nothing was written.
 */
export async function saveRecentFileRecord(record: RecentPdfFileRecord): Promise<boolean> {
  const write = async (content: Blob | Uint8Array | undefined) => {
    const db = await openRecentDb();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    const meta = tx.objectStore(META_STORE);
    const blobs = tx.objectStore(BLOB_STORE);

    // The content first: should it be refused on the spot, no light record is left behind that speaks of it.
    if (content) blobs.put({ id: record.id, pdfBytes: content, length: record.pdfBytes!.byteLength });
    else blobs.delete(record.id);
    meta.put(toMeta(record));

    const all = meta.getAll();
    all.onsuccess = () => {
      const others = (all.result as RecentPdfFileMeta[])
        .filter((item) => item.id !== record.id)
        .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
      // This may be the only place that still has edits which were not saved: those stay, however many there are.
      const saved = others.filter((item) => !item.hasUnsavedEdits);
      for (const old of saved.slice(0, Math.max(0, others.length + 1 - MAX_RECENT_FILES))) {
        meta.delete(old.id);
        blobs.delete(old.id);
      }
    };
    await done(tx);
  };
  const { pdfBytes } = record;
  try {
    if (!pdfBytes || !keepsBlobs()) {
      await write(pdfBytes && new Uint8Array(pdfBytes));
      return true;
    }
    try {
      await write(new Blob([pdfBytes as BlobPart]));
    } catch (err) {
      // Some browsers refuse blobs in their private windows. A full storage is another matter: no second try.
      const name = (err as { name?: string } | null)?.name;
      if (name !== 'DataCloneError' && name !== 'UnknownError') throw err;
      console.warn('Could not keep the recent file as a blob:', err);
      await write(new Uint8Array(pdfBytes));
    }
    return true;
  } catch (err) {
    console.warn('Could not save recent file to IndexedDB:', err);
    return false;
  }
}

/**
 * Phones: the draft holds the content of this entry now, so the entry's own copy goes. Only while the entry has unsaved
 * edits: a draft lasts no longer than those. True when the copy went.
 */
export async function giveContentToDraft(id: string, content: string): Promise<boolean> {
  let gave = false;
  try {
    const db = await openRecentDb();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    const store = tx.objectStore(META_STORE);
    const get = store.get(id);
    get.onsuccess = () => {
      const existing = get.result as RecentPdfFileMeta | undefined;
      if (!existing?.hasUnsavedEdits) return;
      store.put({ ...existing, contentInDraft: true, draftContent: content });
      tx.objectStore(BLOB_STORE).delete(id);
      gave = true;
    };
    await done(tx);
    return gave;
  } catch (err) {
    console.warn('Could not give a recent file to its draft:', err);
    return false;
  }
}

/** Updates only the light record (last page, edits, thumbnail...). Never touches the PDF bytes. */
export async function updateRecentFileMeta(id: string, patch: Partial<RecentPdfFileMeta>): Promise<void> {
  try {
    const db = await openRecentDb();
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    const get = store.get(id);
    get.onsuccess = () => {
      const existing = get.result as RecentPdfFileMeta | undefined;
      if (existing) store.put({ ...existing, ...patch, id });
    };
    await done(tx);
  } catch (err) {
    console.warn('Could not update recent file in IndexedDB:', err);
  }
}

/** Gives an entry another key, and changes its light record on the way. */
export async function moveRecentFileRecord(
  id: string,
  newId: string,
  patch: Partial<RecentPdfFileMeta>
): Promise<void> {
  try {
    const db = await openRecentDb();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    for (const [name, change] of [
      [META_STORE, patch],
      [BLOB_STORE, {}],
    ] as const) {
      const store = tx.objectStore(name);
      const get = store.get(id);
      get.onsuccess = () => {
        if (!get.result) return;
        store.put({ ...get.result, ...change, id: newId });
        store.delete(id);
      };
    }
    await done(tx);
  } catch (err) {
    console.warn('Could not move a recent file in IndexedDB:', err);
  }
}

export async function removeRecentFileRecord(id: string): Promise<void> {
  try {
    const db = await openRecentDb();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    await done(tx);
  } catch {
    // ignore
  }
}

export async function clearAllRecentFiles(): Promise<void> {
  try {
    const db = await openRecentDb();
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).clear();
    tx.objectStore(BLOB_STORE).clear();
    await done(tx);
  } catch {
    // ignore
  }
}
