import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenPdfDocumentTab, RecentPdfFileMeta } from '../types/pdf';
import { getPlatform } from '../platform';
import { requestConfirm } from '../platform/confirmHost';
import { hasUnsavedChanges } from '../services/dirtyState';
import { useLatest } from './useLatest';
import {
  clearAllRecentFiles,
  getAllRecentFiles,
  removeRecentFileRecord,
  saveRecentFileRecord,
  updateRecentFileMeta,
} from '../services/recentFilesDb';
import { clearViewPrefs, removeViewPrefs } from '../services/viewPrefs';
import { useUiStore } from '../state/uiStore';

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
  // Which exact PDF bytes are already stored in IndexedDB per recent file, so moving between pages
  // only rewrites the small record instead of the whole PDF.
  const persistedRecentBytesRef = useRef<Map<string, Uint8Array>>(new Map());
  // tab id -> key of that file in "Recent files" (path on disk, or name + fingerprint of the opened bytes).
  // Fixed when the tab opens, so renaming ("Save as") or editing the PDF never creates a second entry.
  const recentIdByTabRef = useRef<Map<string, string>>(new Map());

  const refreshRecentFiles = useCallback(async () => {
    setRecentFiles(await getAllRecentFiles());
  }, []);

  useEffect(() => {
    void refreshRecentFiles();
  }, [refreshRecentFiles]);

  /**
   * Writes what a tab holds into its entry. `asSaved` writes the state it was last saved in instead: the user closed
   * it and let the later changes go.
   */
  const rememberTab = useCallback(
    async (
      tab: OpenPdfDocumentTab,
      options: { asSaved?: boolean; patch?: Partial<RecentPdfFileMeta> } = {}
    ) => {
      const id = recentIdByTabRef.current.get(tab.id) ?? tab.desktopFilePath ?? `file_${tab.fileName}`;
      const edits = options.asSaved ? tab.savedState : tab;
      const meta: Partial<RecentPdfFileMeta> = {
        fileName: tab.fileName,
        desktopFilePath: tab.desktopFilePath,
        totalPages: tab.totalPages,
        lastPage: tab.currentPage,
        diskFingerprint: tab.diskFingerprint,
        ...options.patch,
      };
      if (tab.password) {
        // For password-protected PDFs, keep the original encrypted blob in recent_blobs untouched
        // so reopening always prompts for the password and decrypted bytes never hit IndexedDB.
        await updateRecentFileMeta(id, {
          ...meta,
          thumbnailDataUrl: undefined,
          annotations: [],
          formFields: [],
        });
        return;
      }
      Object.assign(meta, {
        annotations: edits.annotations,
        formFields: edits.formFields,
        watermark: edits.watermark,
        pageNumbers: edits.pageNumbers,
        metadata: edits.metadata,
        hasUnsavedEdits: !options.asSaved && hasUnsavedChanges(tab),
      });
      if (persistedRecentBytesRef.current.get(id) === edits.pdfBytes) {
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
        pdfBytes: edits.pdfBytes,
      });
      persistedRecentBytesRef.current.set(id, edits.pdfBytes);
    },
    [latestList]
  );

  /** From now on the entries stay as they are: the window is closing. */
  const pausedRef = useRef(false);
  const pauseUpdates = useCallback(() => {
    pausedRef.current = true;
  }, []);

  // Update the entry when the user navigates pages or edits annotations / fields.
  useEffect(() => {
    if (!activeDoc) return;
    const timer = window.setTimeout(async () => {
      if (pausedRef.current) return;
      await rememberTab(activeDoc, {
        patch: {
          lastOpenedAt: Date.now(),
          ...(firstThumbnail ? { thumbnailDataUrl: firstThumbnail } : {}),
        },
      });
      void refreshRecentFiles();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [activeDoc, firstThumbnail, rememberTab, refreshRecentFiles]);

  const removeRecent = useCallback(
    async (id: string) => {
      const path = latestList.current.find((rec) => rec.id === id)?.desktopFilePath;
      await removeRecentFileRecord(id);
      removeViewPrefs(id);
      if (path) await getPlatform().desktop?.forgetFiles([path]);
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
    await getPlatform().desktop?.forgetFiles(null);
    await refreshRecentFiles();
  }, [refreshRecentFiles]);

  return {
    recentFiles,
    refreshRecentFiles,
    rememberTab,
    pauseUpdates,
    persistedRecentBytesRef,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  };
}
