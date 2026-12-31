/**
 * Phones: unsaved work has a second copy in the app's own files (`services/draftSync`). The desktop and web builds take
 * `useNoDrafts` and hold none of this.
 */
import { useCallback, useEffect, useRef } from 'react';
import type { OpenPdfDocumentTab, RecentPdfFileMeta } from '../types/pdf';
import { getPlatform } from '../platform';
import { hasUnsavedChanges } from '../services/dirtyState';
import { isNativeContent } from '../services/nativeCopy';
import { readContent, versionOf, type PdfContent } from '../services/pdfContent';
import { getRecentFileBytes } from '../services/recentFilesDb';
import type { DraftSync } from '../services/draftSync';
import { useLatest } from './useLatest';
import { showToast, useUiStore } from '../state/uiStore';

export interface PhoneDrafts {
  /** Once, before the list is shown or written. */
  start(): Promise<void>;
  /** The content of an entry: its own copy, or what its draft holds. */
  contentOf(entry: RecentPdfFileMeta): Promise<Uint8Array | undefined>;
  /** After an entry was written: its draft follows. */
  mirror(entry: RecentPdfFileMeta, content: PdfContent, locked?: boolean): void;
  drop(ids: string[]): Promise<void>;
  move(id: string, to: string): void;
  clear(): Promise<void>;
}

interface Options {
  activeDoc: OpenPdfDocumentTab | undefined;
  isTooLargeToEdit: (size: number) => boolean;
  /** Writes what is still to be written into "Recent files"; resolves when it is there. */
  writeNow: () => Promise<void>;
  /** A draft holds this version of an entry's content now. */
  onKept: (id: string, version: number, content: string) => void;
}

/** Nothing: every use of it stands behind `__MOBILE__`. */
export const useNoDrafts = (_options: Options) => null as unknown as PhoneDrafts;

const say = (ar: string, en: string) => showToast(useUiStore.getState().lang === 'ar' ? ar : en, 'problem');
const warn = (error: unknown) => console.warn('Drafts:', error);

export function usePhoneDrafts({ activeDoc, isTooLargeToEdit, writeNow, onKept }: Options): PhoneDrafts {
  const kept = useLatest(onKept);
  const loaded = useRef<Promise<DraftSync | null> | null>(null);
  const sync = useCallback((): Promise<DraftSync | null> => {
    loaded.current ??= import('../services/draftSync').then(({ createDraftSync }) => {
      const shell = getPlatform().mobile;
      if (!shell) return null;
      return createDraftSync(shell.drafts, shell, {
        kept: (id, version, content) => kept.current(id, version, content),
        noRoom: (name) =>
          say(
            `لا توجد مساحة كافية للاحتفاظ بتعديلات «${name}». احفظ الملف`,
            `There is no room to keep the changes of "${name}". Save the file`
          ),
        unread: () =>
          say(
            'تعذرت قراءة العمل غير المحفوظ الذي احتفظ به التطبيق. بقي في مكانه',
            'The unsaved work the app had kept could not be read. It stays where it is'
          ),
      });
    });
    return loaded.current;
  }, [kept]);

  const api = useRef<PhoneDrafts | null>(null);
  api.current ??= {
    start: async () => (await sync())?.start(),
    contentOf: async (entry) => {
      const drafts = await sync();
      return drafts ? drafts.contentOf(entry) : getRecentFileBytes(entry.id);
    },
    mirror: (entry, content, locked = false) => {
      void sync()
        .then((drafts) =>
          drafts?.write({
            id: entry.id,
            fileName: entry.fileName,
            unsaved: Boolean(entry.hasUnsavedEdits),
            locked,
            tooLarge: isTooLargeToEdit(content.byteLength),
            meta: entry,
            version: versionOf(content),
            read: () => readContent(content),
            copy: isNativeContent(content) ? content : undefined,
          })
        )
        .catch(warn);
    },
    drop: async (ids) => {
      await (await sync())?.drop(ids).catch(warn);
    },
    move: (id, to) => {
      void sync()
        .then((drafts) => drafts?.move(id, to))
        .catch(warn);
    },
    clear: async () => {
      await (await sync())?.clear().catch(warn);
    },
  };

  // Put away, the app may be ended without another word. What waits to be written or sent goes now.
  useEffect(() => {
    const putAway = (event: Event) => {
      if (event.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
      void writeNow()
        .then(async () => (await sync())?.flush())
        .catch(warn);
    };
    document.addEventListener('visibilitychange', putAway);
    window.addEventListener('pagehide', putAway);
    return () => {
      document.removeEventListener('visibilitychange', putAway);
      window.removeEventListener('pagehide', putAway);
    };
  }, [writeNow, sync]);

  // Nothing of a document with a password is kept, which is said at its first change.
  const told = useRef(new Set<string>());
  useEffect(() => {
    if (!activeDoc?.password || told.current.has(activeDoc.id) || !hasUnsavedChanges(activeDoc)) return;
    told.current.add(activeDoc.id);
    say(
      'هذا الملف محمي بكلمة سر، فلا يحتفظ التطبيق بتعديلاتك. احفظه قبل أن تترك التطبيق',
      'This file has a password, so the app does not keep your changes. Save it before you leave the app'
    );
  }, [activeDoc]);

  return api.current;
}
