import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenPdfDocumentTab, RecentPdfFileMeta, RecentPdfFileRecord } from '../types/pdf';
import { getPlatform } from '../platform';
import { requestConfirm } from '../platform/confirmHost';
import { editSignature, hasUnsavedChanges } from '../services/dirtyState';
import { readContent, versionOf } from '../services/pdfContent';
import { useLatest } from './useLatest';
import {
  clearAllRecentFiles,
  getAllRecentFiles,
  moveRecentFileRecord,
  removeRecentFileRecord,
  saveRecentFileRecord,
  updateRecentFileMeta,
} from '../services/recentFilesDb';
import { clearViewPrefs, removeViewPrefs } from '../services/viewPrefs';
import { useUiStore } from '../state/uiStore';

const COPY = 'copy_';

/** A key that belongs to no file on disk. */
export const looseId = () => `${COPY}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

/** Null where the file at the tab's place holds these pages and can be opened again: then no copy of it is kept. */
const contentToKeep = (tab: OpenPdfDocumentTab, version: number): number | null =>
  tab.desktopFilePath && tab.contentInFile === version ? null : version;

interface RememberOptions {
  /** Write the state the tab was last saved in: the user closed it and let the later changes go. */
  asSaved?: boolean;
  patch?: Partial<RecentPdfFileMeta>;
  /** The file as it was written, for a document with a password: nothing of it is kept unlocked. */
  lockedFile?: Uint8Array;
}

/**
 * The "Recent files" list (IndexedDB) and the upkeep of the active document's entry in it: its last page,
 * thumbnail and unsaved edits are written a moment after they change.
 */
export function useRecentFiles(
  activeDoc: OpenPdfDocumentTab | undefined,
  firstThumbnail: string | undefined
) {
  const [recentFiles, setRecentFiles] = useState<RecentPdfFileMeta[]>([]);
  const latestList = useLatest(recentFiles);
  // Which exact PDF bytes are already stored in IndexedDB per recent file (null: the entry keeps none), so moving
  // between pages only rewrites the small record instead of the whole PDF.
  const persistedRecentBytesRef = useRef<Map<string, number | null>>(new Map());
  // tab id -> key of that file in "Recent files": its path on disk, or name + fingerprint of the opened bytes. No two
  // tabs with a file on disk share one: the unsaved work of one would be written over that of the other.
  const recentIdByTabRef = useRef<Map<string, string>>(new Map());

  const refreshRecentFiles = useCallback(async () => {
    setRecentFiles(await getAllRecentFiles());
  }, []);

  useEffect(() => {
    void refreshRecentFiles();
  }, [refreshRecentFiles]);

  // Entries are written one after the other: an older state never lands on top of a newer one.
  const lastWriteRef = useRef<Promise<void>>(Promise.resolve());
  const writeInTurn = useCallback((write: () => Promise<void>): Promise<void> => {
    const turn = lastWriteRef.current.then(write);
    lastWriteRef.current = turn.catch(() => {});
    return turn;
  }, []);

  const writeEntry = useCallback(
    async (id: string, tab: OpenPdfDocumentTab, options: RememberOptions) => {
      const edits = options.asSaved ? tab.savedState : tab;
      const meta: Partial<RecentPdfFileMeta> = {
        fileName: tab.fileName,
        // A tab without a place does not know that its file moved away: the entry keeps looking for it.
        ...(tab.desktopFilePath ? { desktopFilePath: tab.desktopFilePath } : {}),
        totalPages: tab.totalPages,
        lastPage: tab.currentPage,
        diskFingerprint: tab.diskFingerprint,
        unconfirmedSave: tab.unconfirmedSave && {
          fingerprint: tab.unconfirmedSave.fingerprint,
          untouched: !options.asSaved && editSignature(tab) === tab.unconfirmedSave.signature,
        },
        ...options.patch,
      };
      if (tab.password) {
        // For password-protected PDFs, keep the original encrypted blob in recent_blobs untouched
        // so reopening always prompts for the password and decrypted bytes never hit IndexedDB.
        const locked = { ...meta, thumbnailDataUrl: undefined, annotations: [], formFields: [] };
        if (!options.lockedFile) return updateRecentFileMeta(id, locked);
        return saveRecentFileRecord({
          ...(locked as Partial<RecentPdfFileMeta> as RecentPdfFileMeta),
          lastOpenedAt: Date.now(),
          id,
          fileSize: options.lockedFile.byteLength,
          pdfBytes: options.lockedFile,
        });
      }
      Object.assign(meta, {
        annotations: edits.annotations,
        formFields: edits.formFields,
        watermark: edits.watermark,
        pageNumbers: edits.pageNumbers,
        metadata: edits.metadata,
        hasUnsavedEdits: !options.asSaved && hasUnsavedChanges(tab),
      });
      const version = contentToKeep(tab, versionOf(edits.pdfBytes));
      if (persistedRecentBytesRef.current.get(id) === version) {
        await updateRecentFileMeta(id, meta);
        return;
      }
      // new or changed PDF (e.g. a page was deleted)
      const known = latestList.current.find((rec) => rec.id === id);
      await saveRecentFileRecord({
        ...known,
        ...(meta as RecentPdfFileMeta),
        lastOpenedAt: meta.lastOpenedAt ?? known?.lastOpenedAt ?? Date.now(),
        id,
        fileSize: edits.pdfBytes.byteLength,
        pdfBytes: version === null ? undefined : await readContent(edits.pdfBytes),
      });
      persistedRecentBytesRef.current.set(id, version);
    },
    [latestList]
  );

  /** A file that was just opened: its entry, with the content unless the file itself can be opened again. */
  const addEntry = useCallback(
    (record: RecentPdfFileRecord): Promise<void> =>
      writeInTurn(async () => {
        await saveRecentFileRecord(record);
        persistedRecentBytesRef.current.set(record.id, record.pdfBytes ? versionOf(record.pdfBytes) : null);
      }),
    [writeInTurn]
  );

  /** Writes what a tab holds into its entry. */
  const rememberTab = useCallback(
    (tab: OpenPdfDocumentTab, options: RememberOptions = {}): Promise<void> => {
      const id = recentIdByTabRef.current.get(tab.id) ?? tab.desktopFilePath ?? `file_${tab.fileName}`;
      return writeInTurn(() =>
        // a loose copy whose changes are not wanted is of no use to anybody
        options.asSaved && id.startsWith(COPY) ? removeRecentFileRecord(id) : writeEntry(id, tab, options)
      );
    },
    [writeInTurn, writeEntry]
  );

  /**
   * Gives an entry a key of its own, away from the file on disk it belonged to: the file has another content now. The
   * answer is the new key.
   */
  const separateEntry = useCallback(
    (id: string): string => {
      const own = looseId();
      void writeInTurn(async () => {
        await moveRecentFileRecord(id, own, { desktopFilePath: undefined, diskFingerprint: undefined });
        const stored = persistedRecentBytesRef.current.get(id);
        persistedRecentBytesRef.current.delete(id);
        if (stored !== undefined) persistedRecentBytesRef.current.set(own, stored);
        void refreshRecentFiles();
      });
      return own;
    },
    [writeInTurn, refreshRecentFiles]
  );

  /**
   * The tab was saved as another file: from now on its entry is the one of that file. The answer is what the new entry
   * takes over from the old one.
   */
  const followToNewFile = useCallback(
    (tab: OpenPdfDocumentTab, newPath: string): Partial<RecentPdfFileMeta> => {
      const oldId = recentIdByTabRef.current.get(tab.id);
      if (!oldId || oldId === newPath) return {};
      const thumbnailDataUrl = latestList.current.find((rec) => rec.id === oldId)?.thumbnailDataUrl;
      if (oldId === tab.desktopFilePath) {
        void rememberTab(tab, { asSaved: true }); // the file it came from is as it was saved last
      } else {
        // what was never a file on disk has no use any more
        void writeInTurn(() => removeRecentFileRecord(oldId));
        persistedRecentBytesRef.current.delete(oldId);
      }
      recentIdByTabRef.current.set(tab.id, newPath);
      return thumbnailDataUrl ? { thumbnailDataUrl } : {};
    },
    [latestList, rememberTab, writeInTurn]
  );

  /** From now on the entries stay as they are: the window is closing. */
  const pausedRef = useRef(false);
  const pauseUpdates = useCallback(() => {
    pausedRef.current = true;
  }, []);

  // Update the entry when the user navigates pages or edits annotations / fields.
  const waitingRef = useRef<{ tabId: string; write: () => void } | null>(null);
  useEffect(() => {
    // Another tab came on the screen before the last changes of the one before it were written.
    if (waitingRef.current && waitingRef.current.tabId !== activeDoc?.id) waitingRef.current.write();
    if (!activeDoc) return;
    const write = () => {
      window.clearTimeout(timer);
      waitingRef.current = null;
      if (pausedRef.current || !recentIdByTabRef.current.has(activeDoc.id)) return;
      void rememberTab(activeDoc, {
        patch: {
          lastOpenedAt: Date.now(),
          ...(firstThumbnail ? { thumbnailDataUrl: firstThumbnail } : {}),
        },
      }).then(refreshRecentFiles);
    };
    const timer = window.setTimeout(write, 1200);
    waitingRef.current = { tabId: activeDoc.id, write };
    return () => window.clearTimeout(timer);
  }, [activeDoc, firstThumbnail, rememberTab, refreshRecentFiles]);

  const removeRecent = useCallback(
    async (id: string) => {
      const path = latestList.current.find((rec) => rec.id === id)?.desktopFilePath;
      await removeRecentFileRecord(id);
      removeViewPrefs(id);
      if (path) await getPlatform().files?.forgetFiles([path]);
      await refreshRecentFiles();
    },
    [refreshRecentFiles, latestList]
  );

  const clearRecent = useCallback(async () => {
    const confirmed = await requestConfirm(
      useUiStore.getState().lang === 'ar'
        ? 'مسح سجل الملفات الأخيرة؟ ملفاتك في جهازك لا تتأثر، لكن النسخ والتعديلات المحفوظة داخل البرنامج تُحذف'
        : 'Clear the recent files list? The files on your device stay, but the copies and edits kept inside the app are deleted'
    );
    if (!confirmed) return;
    await clearAllRecentFiles();
    clearViewPrefs();
    await getPlatform().files?.forgetFiles(null);
    await refreshRecentFiles();
  }, [refreshRecentFiles]);

  return {
    recentFiles,
    refreshRecentFiles,
    writeInTurn,
    addEntry,
    rememberTab,
    separateEntry,
    followToNewFile,
    pauseUpdates,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  };
}
