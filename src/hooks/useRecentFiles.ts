import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenPdfDocumentTab, RecentPdfFileMeta, RecentPdfFileRecord } from '../types/pdf';
import { getPlatform } from '../platform';
import type { PdfContent } from '../services/pdfContent';
import { useNoDrafts, usePhoneDrafts } from './usePhoneDrafts';
import { requestConfirm } from '../platform/confirmHost';
import { editSignature, hasUnsavedChanges } from '../services/dirtyState';
import { readContent, versionOf } from '../services/pdfContent';
import { useLatest } from './useLatest';
import {
  clearAllRecentFiles,
  getAllRecentFiles,
  getRecentFileBytes,
  giveContentToDraft,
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

const warn = (error: unknown) => console.warn('Drafts:', error);
const never = () => false;
// One or the other for the whole life of a build, so the order of hooks never changes.
const useDrafts = __MOBILE__ ? usePhoneDrafts : useNoDrafts;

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
  firstThumbnail: string | undefined,
  /** Larger than the app edits: there are no edits to keep. */
  isTooLargeToEdit: (size: number) => boolean = never
) {
  const [recentFiles, setRecentFiles] = useState<RecentPdfFileMeta[]>([]);
  const latestList = useLatest(recentFiles);
  // Which exact PDF bytes are already stored in IndexedDB per recent file (null: the entry keeps none), so moving
  // between pages only rewrites the small record instead of the whole PDF.
  const persistedRecentBytesRef = useRef<Map<string, number | null>>(new Map());
  // Phones: the entries whose copy went to their draft. Before such a draft may go, the entry gets its content back.
  const givenUpRef = useRef<Set<string>>(new Set());
  // tab id -> key of that file in "Recent files": its path on disk, or name + fingerprint of the opened bytes. No two
  // tabs with a file on disk share one: the unsaved work of one would be written over that of the other.
  const recentIdByTabRef = useRef<Map<string, string>>(new Map());

  const refreshRecentFiles = useCallback(async () => {
    setRecentFiles(await getAllRecentFiles());
  }, []);

  // Entries are written one after the other: an older state never lands on top of a newer one.
  const lastWriteRef = useRef<Promise<void>>(Promise.resolve());
  const writeInTurn = useCallback((write: () => Promise<void>): Promise<void> => {
    const turn = lastWriteRef.current.then(write);
    lastWriteRef.current = turn.catch(() => {});
    return turn;
  }, []);

  const waitingRef = useRef<{ tabId: string; write: () => void } | null>(null);
  /** Writes now what waits for its moment. */
  const writeNow = useCallback(() => {
    waitingRef.current?.write();
    return writeInTurn(async () => {});
  }, [writeInTurn]);
  // Phones: once the draft holds the changed pages, the list needs no second copy of them on the disk.
  const onKept = useCallback(
    (id: string, version: number, content: string) => {
      if (!__MOBILE__) return;
      void writeInTurn(async () => {
        // the entry may hold a newer content, or none, by now
        if (persistedRecentBytesRef.current.get(id) !== version) return;
        if (await giveContentToDraft(id, content)) givenUpRef.current.add(id);
      });
    },
    [writeInTurn]
  );
  const drafts = useDrafts({ activeDoc, isTooLargeToEdit, writeNow, onKept });
  /** The content of an entry: its own copy, or on phones what its draft holds. */
  const contentOf = __MOBILE__
    ? drafts.contentOf
    : (entry: RecentPdfFileMeta) => getRecentFileBytes(entry.id);

  // The first job in turn: what the drafts hold is back in the list before the list is shown or written.
  useEffect(() => {
    void (__MOBILE__ ? writeInTurn(drafts.start).catch(warn).then(refreshRecentFiles) : refreshRecentFiles());
  }, [writeInTurn, drafts, refreshRecentFiles]);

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
        ...(__MOBILE__ && { writtenAt: Date.now() }),
        ...options.patch,
      };
      if (tab.password) {
        // For password-protected PDFs, keep the original encrypted blob in recent_blobs untouched
        // so reopening always prompts for the password and decrypted bytes never hit IndexedDB.
        const locked = { ...meta, thumbnailDataUrl: undefined, annotations: [], formFields: [] };
        if (__MOBILE__) void drafts.drop([id]); // nothing of a locked document is kept unlocked
        if (!options.lockedFile) return updateRecentFileMeta(id, locked);
        await saveRecentFileRecord({
          ...(locked as Partial<RecentPdfFileMeta> as RecentPdfFileMeta),
          lastOpenedAt: Date.now(),
          id,
          fileSize: options.lockedFile.byteLength,
          pdfBytes: options.lockedFile,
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
      const known = latestList.current.find((rec) => rec.id === id);
      const written = {
        ...known,
        ...(meta as RecentPdfFileMeta),
        lastOpenedAt: meta.lastOpenedAt ?? known?.lastOpenedAt ?? Date.now(),
        id,
        fileSize: edits.pdfBytes.byteLength,
      };
      const version = contentToKeep(tab, versionOf(edits.pdfBytes));
      // Nothing is unsaved any more, so the draft is about to go: the content has to be in the entry again first.
      const takeBack = __MOBILE__ && !written.hasUnsavedEdits && givenUpRef.current.has(id);
      if (persistedRecentBytesRef.current.get(id) === version && !takeBack) {
        await updateRecentFileMeta(id, meta);
        if (__MOBILE__) drafts.mirror({ ...written, contentInDraft: version !== null }, edits.pdfBytes);
        return;
      }
      // new or changed PDF (e.g. a page was deleted)
      const stored = await saveRecentFileRecord({
        ...written,
        // a new content is the entry's own until the draft has taken it over
        ...(__MOBILE__ && { contentInDraft: false, draftContent: undefined }),
        pdfBytes: version === null ? undefined : await readContent(edits.pdfBytes),
      });
      if (stored) {
        persistedRecentBytesRef.current.set(id, version);
        givenUpRef.current.delete(id);
      }
      // Where the list could not be written, the draft may be the only copy: it follows unsaved work, and stays.
      if (__MOBILE__ && (stored || written.hasUnsavedEdits))
        drafts.mirror({ ...written, contentInDraft: version !== null }, edits.pdfBytes);
    },
    [latestList, drafts]
  );

  /**
   * A file that was just opened: its entry, with the content unless the file itself can be opened again. `content` is
   * what the tab holds.
   */
  const addEntry = useCallback(
    (record: RecentPdfFileRecord, content: PdfContent): Promise<void> =>
      writeInTurn(async () => {
        const entry = __MOBILE__ ? { ...record, writtenAt: Date.now() } : record;
        if (await saveRecentFileRecord(entry)) {
          persistedRecentBytesRef.current.set(record.id, record.pdfBytes ? versionOf(record.pdfBytes) : null);
          givenUpRef.current.delete(record.id);
        }
        // Work that was brought back is newer in the list than its draft now: the draft follows at once.
        if (__MOBILE__ && entry.hasUnsavedEdits) {
          const { pdfBytes, ...meta } = entry;
          drafts.mirror({ ...meta, contentInDraft: Boolean(pdfBytes) }, content);
        }
      }),
    [writeInTurn, drafts]
  );

  /** Writes what a tab holds into its entry. */
  const rememberTab = useCallback(
    (tab: OpenPdfDocumentTab, options: RememberOptions = {}): Promise<void> => {
      const id = recentIdByTabRef.current.get(tab.id) ?? tab.desktopFilePath ?? `file_${tab.fileName}`;
      return writeInTurn(() => {
        // a loose copy whose changes are not wanted is of no use to anybody
        if (!(options.asSaved && id.startsWith(COPY))) return writeEntry(id, tab, options);
        if (__MOBILE__) void drafts.drop([id]);
        return removeRecentFileRecord(id);
      });
    },
    [writeInTurn, writeEntry, drafts]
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
        if (givenUpRef.current.delete(id)) givenUpRef.current.add(own);
        if (__MOBILE__) drafts.move(id, own);
        void refreshRecentFiles();
      });
      return own;
    },
    [writeInTurn, refreshRecentFiles, drafts]
  );

  /** An entry gets the key of its file. */
  const moveEntry = useCallback(
    (id: string, to: string): Promise<void> =>
      writeInTurn(async () => {
        await moveRecentFileRecord(id, to, {});
        if (givenUpRef.current.delete(id)) givenUpRef.current.add(to);
        if (__MOBILE__) drafts.move(id, to);
      }),
    [writeInTurn, drafts]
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
        if (__MOBILE__) void drafts.drop([oldId]);
        persistedRecentBytesRef.current.delete(oldId);
      }
      recentIdByTabRef.current.set(tab.id, newPath);
      return thumbnailDataUrl ? { thumbnailDataUrl } : {};
    },
    [latestList, rememberTab, writeInTurn, drafts]
  );

  /** From now on the entries stay as they are: the window is closing. */
  const pausedRef = useRef(false);
  const pauseUpdates = useCallback(() => {
    pausedRef.current = true;
  }, []);

  // Update the entry when the user navigates pages or edits annotations / fields.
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
    async (id: string, hasUnsavedEdits = false) => {
      const entry = latestList.current.find((rec) => rec.id === id);
      if (entry && (hasUnsavedEdits || entry.hasUnsavedEdits)) {
        const ar = useUiStore.getState().lang === 'ar';
        const confirmed = await requestConfirm(
          ar
            ? `في «${entry.fileName}» تعديلات غير محفوظة، وإزالته من القائمة تحذفها. هل تريد إزالته؟`
            : `"${entry.fileName}" has unsaved changes, and removing it from the list deletes them. Remove it?`,
          ar
            ? { title: 'إزالة من القائمة', action: 'إزالة' }
            : { title: 'Remove from the list', action: 'Remove' }
        );
        if (!confirmed) return;
      }
      const path = entry?.desktopFilePath;
      await removeRecentFileRecord(id);
      if (__MOBILE__) await drafts.drop([id]);
      removeViewPrefs(id);
      if (path) await getPlatform().files?.forgetFiles([path]);
      await refreshRecentFiles();
    },
    [refreshRecentFiles, latestList, drafts]
  );

  const clearRecent = useCallback(async () => {
    const ar = useUiStore.getState().lang === 'ar';
    const confirmed = await requestConfirm(
      ar
        ? `ملفاتك في جهازك لا تتأثر، لكن النسخ والتعديلات المحفوظة داخل ${__MOBILE__ ? 'التطبيق' : 'البرنامج'} تُحذف.`
        : 'The files on your device stay, but the copies and edits kept inside the app are deleted.',
      ar
        ? { title: 'مسح قائمة الملفات الأخيرة؟', action: 'مسح القائمة' }
        : { title: 'Clear the recent files list?', action: 'Clear the list' }
    );
    if (!confirmed) return;
    await clearAllRecentFiles();
    if (__MOBILE__) await drafts.clear();
    clearViewPrefs();
    await getPlatform().files?.forgetFiles(null);
    await refreshRecentFiles();
  }, [refreshRecentFiles, drafts]);

  return {
    recentFiles,
    refreshRecentFiles,
    writeInTurn,
    addEntry,
    contentOf,
    moveEntry,
    rememberTab,
    separateEntry,
    followToNewFile,
    pauseUpdates,
    recentIdByTabRef,
    removeRecent,
    clearRecent,
  };
}
