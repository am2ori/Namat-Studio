import { create } from 'zustand';
import { clearAllRecentFiles, getAllRecentFiles, removeRecentFileRecord } from '../services/recentFilesDb';
import type { RecentPdfFileMeta } from '../types/pdf';

/** The "Recent files" list shown on the start screen and in the File menu. */
export const useRecentFiles = create<{ files: RecentPdfFileMeta[] }>()(() => ({ files: [] }));

/**
 * Which exact PDF bytes are already stored in IndexedDB per recent file, so moving between pages
 * only rewrites the small record instead of the whole PDF.
 */
export const persistedRecentBytes = new Map<string, Uint8Array>();

/**
 * tab id -> key of that file in "Recent files" (path on disk, or name + fingerprint of the opened bytes).
 * Fixed when the tab opens, so renaming ("Save as") or editing the PDF never creates a second entry.
 */
export const recentIdByTab = new Map<string, string>();

/** Reads the list from IndexedDB again. */
export async function refreshRecentFiles(): Promise<void> {
  useRecentFiles.setState({ files: await getAllRecentFiles() });
}

// (`persistedRecentBytes` is left alone on purpose: a removed entry stays removed even while its tab is
// still open, because the page-by-page update only touches records that exist.)
export async function removeRecentFile(id: string): Promise<void> {
  await removeRecentFileRecord(id);
  await refreshRecentFiles();
}

export async function clearRecentFiles(): Promise<void> {
  await clearAllRecentFiles();
  await refreshRecentFiles();
}
