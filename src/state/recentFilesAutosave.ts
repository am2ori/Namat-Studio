import { saveRecentFileRecord, updateRecentFileMeta } from '../services/recentFilesDb';
import { activeTabOf, useDocStore, type DocumentState } from './documentStore';
import { persistedRecentBytes, recentIdByTab, refreshRecentFiles } from './recentFiles';

/** How long after the last change (a page turn, an edit) the "Recent files" entry is updated. */
export const AUTOSAVE_DELAY_MS = 1200;

/** Everything the "Recent files" entry is made of; when none of these change, nothing is written. */
function snapshot(state: DocumentState): unknown[] | null {
  const tab = activeTabOf(state);
  if (!tab) return null;
  return [
    state.activeId,
    tab.fileName,
    tab.desktopFilePath,
    tab.pdfBytes,
    tab.totalPages,
    tab.currentPage,
    state.thumbnails[0],
    tab.annotations,
    tab.formFields,
  ];
}

const sameValues = (a: unknown[] | null, b: unknown[] | null) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])));

/** Writes the open document's "Recent files" entry: its page, its edits and (if it changed) its bytes. */
export async function saveActiveRecentFile(): Promise<void> {
  const state = useDocStore.getState();
  const tab = activeTabOf(state);
  if (!tab || !state.activeId || !tab.pdfBytes || !tab.fileName) return;

  const recId = recentIdByTab.get(state.activeId) || tab.desktopFilePath || `file_${tab.fileName}`;
  const meta = {
    id: recId,
    fileName: tab.fileName,
    desktopFilePath: tab.desktopFilePath,
    totalPages: tab.totalPages,
    lastPage: tab.currentPage,
    lastOpenedAt: Date.now(),
    fileSize: tab.pdfBytes.byteLength,
    thumbnailDataUrl: state.thumbnails[0] || undefined,
    annotations: tab.annotations,
    formFields: tab.formFields,
  };
  if (persistedRecentBytes.get(recId) === tab.pdfBytes) {
    await updateRecentFileMeta(recId, meta); // same PDF as before: only the small record changes
  } else {
    await saveRecentFileRecord({ ...meta, pdfBytes: tab.pdfBytes }); // new or changed PDF (e.g. a page was deleted)
    persistedRecentBytes.set(recId, tab.pdfBytes);
  }
  void refreshRecentFiles();
}

/**
 * Keeps the open document's "Recent files" entry up to date as the user reads and edits: waits for
 * `AUTOSAVE_DELAY_MS` of quiet after the last change, so turning pages quickly writes once.
 */
export function startRecentFilesAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = useDocStore.subscribe((state, previous) => {
    const now = snapshot(state);
    if (sameValues(now, snapshot(previous))) return;
    clearTimeout(timer);
    timer = undefined;
    if (!now) return; // nothing open: nothing to write (a write that was waiting is cancelled above)
    timer = setTimeout(() => void saveActiveRecentFile(), AUTOSAVE_DELAY_MS);
  });
  return () => {
    stop();
    clearTimeout(timer);
  };
}
