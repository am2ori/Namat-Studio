import { useCallback, useEffect, useRef, useState } from 'react';
import type { PdfAnnotation, PdfFormField, RecentPdfFileMeta } from '../types/pdf';
import {
  clearAllRecentFiles,
  getAllRecentFiles,
  removeRecentFileRecord,
  saveRecentFileRecord,
  updateRecentFileMeta,
} from '../services/recentFilesDb';
import { clearViewPrefs, removeViewPrefs } from '../services/viewPrefs';

export interface ActiveDocumentForRecents {
  activeDocId: string;
  pdfBytes: Uint8Array | null;
  fileName: string;
  desktopFilePath: string | undefined;
  totalPages: number;
  currentPage: number;
  firstThumbnail: string | undefined;
  annotations: PdfAnnotation[];
  formFields: PdfFormField[];
  /** When true, never write visual thumbnails, annotations, form fields, or decrypted bytes to IndexedDB. */
  isPasswordProtected?: boolean;
}

/**
 * The "Recent files" list (IndexedDB) and the upkeep of the active document's entry in it: its last page,
 * thumbnail and unsaved edits are written a moment after they change.
 */
export function useRecentFiles(active: ActiveDocumentForRecents) {
  const {
    activeDocId,
    pdfBytes,
    fileName,
    desktopFilePath,
    totalPages,
    currentPage,
    firstThumbnail,
    annotations,
    formFields,
    isPasswordProtected = false,
  } = active;
  const [recentFiles, setRecentFiles] = useState<RecentPdfFileMeta[]>([]);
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

  // Update the entry when the user navigates pages or edits annotations / fields.
  useEffect(() => {
    if (!activeDocId || !pdfBytes || !fileName) return;
    const timer = window.setTimeout(async () => {
      const recId = recentIdByTabRef.current.get(activeDocId) || desktopFilePath || `file_${fileName}`;
      const meta = {
        id: recId,
        fileName,
        desktopFilePath,
        totalPages,
        lastPage: currentPage,
        lastOpenedAt: Date.now(),
        fileSize: pdfBytes.byteLength,
        thumbnailDataUrl: isPasswordProtected ? undefined : firstThumbnail || undefined,
        annotations: isPasswordProtected ? [] : annotations,
        formFields: isPasswordProtected ? [] : formFields,
      };
      if (isPasswordProtected || persistedRecentBytesRef.current.get(recId) === pdfBytes) {
        // For password-protected PDFs, keep the original encrypted blob in recent_blobs untouched
        // so reopening always prompts for the password and decrypted bytes never hit IndexedDB.
        await updateRecentFileMeta(recId, meta);
      } else {
        await saveRecentFileRecord({ ...meta, pdfBytes }); // new or changed PDF (e.g. a page was deleted)
        persistedRecentBytesRef.current.set(recId, pdfBytes);
      }
      void refreshRecentFiles();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    activeDocId,
    fileName,
    desktopFilePath,
    pdfBytes,
    totalPages,
    currentPage,
    firstThumbnail,
    annotations,
    formFields,
    isPasswordProtected,
    refreshRecentFiles,
  ]);

  const removeRecent = useCallback(
    async (id: string) => {
      await removeRecentFileRecord(id);
      removeViewPrefs(id);
      await refreshRecentFiles();
    },
    [refreshRecentFiles]
  );

  const clearRecent = useCallback(async () => {
    await clearAllRecentFiles();
    clearViewPrefs();
    await refreshRecentFiles();
  }, [refreshRecentFiles]);

  return {
    recentFiles,
    refreshRecentFiles,
    persistedRecentBytesRef,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  };
}
