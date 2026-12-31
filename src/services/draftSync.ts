/**
 * Phones: what "Recent files" and the native drafts owe each other. The list in the web view's storage stays what the
 * page reads; a draft is where unsaved work survives that storage being emptied, or the file being gone.
 *
 * At the start, before anything is shown or written, an entry that is missing or older than its draft is written again
 * from the draft, without content. Whoever needs content asks `contentOf`. Loaded by the phone apps only.
 */
import type { DraftStore, MobileShell } from '../platform/types';
import type { RecentPdfFileMeta } from '../types/pdf';
import { createDraftMirror, type DraftMirrorEvents } from './draftMirror';
import {
  getAllRecentFiles,
  getRecentFileBytes,
  saveRecentFileRecord,
  UnreadableContentError,
} from './recentFilesDb';

/** How many starts in a row ended while the drafts were being read. */
export const STARTS_KEY = 'drafts.starting';
/** After this many, a start goes on without them, so that nothing in them can lock the person out. */
const MOST_FAILED_STARTS = 2;

export interface DraftSyncEvents extends DraftMirrorEvents {
  /** The unsaved work kept by the app could not be read at this start. It stays where it is. */
  unread(): void;
}

function metaOf(text: string): RecentPdfFileMeta | null {
  try {
    const meta = JSON.parse(text) as RecentPdfFileMeta;
    return typeof meta?.writtenAt === 'number' && typeof meta.fileName === 'string' ? meta : null;
  } catch {
    return null;
  }
}

export function createDraftSync(
  store: DraftStore,
  shell: Pick<MobileShell, 'keep' | 'kept'>,
  events: DraftSyncEvents
) {
  const mirror = createDraftMirror(store, events);

  const giveUp = () => {
    mirror.keepEverything();
    events.unread();
  };

  /**
   * The app ended after an entry that had given its copy up was written as saved, and before it had the content back.
   * False when it still does not: then the draft stays.
   */
  const giveBack = async (entry: RecentPdfFileMeta, meta: RecentPdfFileMeta): Promise<boolean> => {
    if (!entry.draftContent || meta.draftContent !== entry.draftContent) return false;
    const pdfBytes = await store.read(entry.id);
    if (!pdfBytes) return false;
    return saveRecentFileRecord({ ...entry, contentInDraft: false, draftContent: undefined, pdfBytes });
  };

  const rebuild = async () => {
    const entries = new Map((await getAllRecentFiles()).map((entry) => [entry.id, entry]));
    const stale: string[] = [];
    const found = await store.list();
    mirror.know(found.map((draft) => draft.id));
    for (const draft of found) {
      const meta = metaOf(draft.meta);
      if (!meta) continue; // nothing to tell from: it stays
      const entry = entries.get(draft.id);
      if (!entry || (entry.writtenAt ?? 0) < meta.writtenAt!) {
        // Without content: an older copy in the entry goes, so that the draft's is the one that is read.
        await saveRecentFileRecord({ ...meta, id: draft.id, hasUnsavedEdits: true });
      } else if (!entry.hasUnsavedEdits) {
        // saved or given up, and the draft was left behind
        if (!entry.contentInDraft || (await giveBack(entry, meta))) stale.push(draft.id);
      }
    }
    const written = new Set((await getAllRecentFiles()).map((entry) => entry.id));
    for (const draft of await store.list()) {
      if (metaOf(draft.meta) && !written.has(draft.id)) throw new Error('A draft has no entry after all');
    }
    if (stale.length > 0) await mirror.drop(stale);
  };

  return {
    /** Once, before the list is shown and before anything is written. Never rejects. */
    async start(): Promise<void> {
      try {
        const failed = Number(await shell.kept(STARTS_KEY)) || 0;
        if (failed >= MOST_FAILED_STARTS) {
          await shell.keep(STARTS_KEY, null);
          giveUp();
          return;
        }
        await shell.keep(STARTS_KEY, String(failed + 1));
        await rebuild();
        await shell.keep(STARTS_KEY, null);
      } catch (error) {
        console.warn('Could not read the drafts:', error);
        giveUp();
      }
    },

    /**
     * The content of an entry: its own copy, or else what its draft holds. Undefined when neither has one. Rejects when
     * there is one that cannot be read and no draft as new stands in for it.
     */
    async contentOf(entry: RecentPdfFileMeta): Promise<Uint8Array | undefined> {
      const fromDraft = async (): Promise<Uint8Array | undefined> => {
        if (!entry.hasUnsavedEdits && !entry.contentInDraft) return undefined;
        const draft = (await store.list()).find((d) => d.id === entry.id);
        const meta = draft && metaOf(draft.meta);
        if (!meta) return undefined;
        // The very content the entry gave up its copy for, however old what is beside it. Else an older draft holds
        // older pages: the marks of the entry may not fit them.
        const same = Boolean(entry.draftContent) && meta.draftContent === entry.draftContent;
        return same || meta.writtenAt! >= (entry.writtenAt ?? 0) ? store.read(entry.id) : undefined;
      };
      try {
        return (await getRecentFileBytes(entry.id)) ?? (await fromDraft());
      } catch (error) {
        if (!(error instanceof UnreadableContentError)) throw error;
        const bytes = await fromDraft();
        if (!bytes) throw error;
        return bytes;
      }
    },

    write: mirror.write,
    flush: mirror.flush,
    drop: mirror.drop,
    move: mirror.move,
    /** The whole list was cleared by the person. */
    async clear(): Promise<void> {
      await mirror.drop((await store.list()).map((draft) => draft.id));
    },
  };
}

export type DraftSync = ReturnType<typeof createDraftSync>;
