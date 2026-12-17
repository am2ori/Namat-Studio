import { RecentPdfFileRecord } from '../types/pdf';

const DB_NAME = 'uts_pdf_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'recent_files';
const MAX_RECENT_FILES = 16;

function openRecentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('lastOpenedAt', 'lastOpenedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllRecentFiles(): Promise<RecentPdfFileRecord[]> {
  try {
    const db = await openRecentDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as RecentPdfFileRecord[]) || [];
        list.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveRecentFileRecord(record: RecentPdfFileRecord): Promise<void> {
  try {
    const db = await openRecentDb();
    const existing = await getAllRecentFiles();

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        ...record,
        pdfBytes: new Uint8Array(record.pdfBytes),
      });

      // Prune oldest records if exceeding MAX_RECENT_FILES
      const others = existing.filter((item) => item.id !== record.id);
      if (others.length >= MAX_RECENT_FILES) {
        const toDelete = others.slice(MAX_RECENT_FILES - 1);
        for (const oldItem of toDelete) {
          store.delete(oldItem.id);
        }
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Could not save recent file to IndexedDB:', err);
  }
}

export async function removeRecentFileRecord(id: string): Promise<void> {
  try {
    const db = await openRecentDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function clearAllRecentFiles(): Promise<void> {
  try {
    const db = await openRecentDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
