/**
 * The phone apps' second, durable copy of unsaved work: a native draft for each entry of "Recent files" that has edits
 * not saved yet, under the entry's own id. This part sends; `draftSync` decides what and when at the start.
 */
import type { DraftStore } from '../platform/types';
import { fingerprintBytes } from './fileFingerprint';
import { fingerprintOfCopy, type NativeContent } from './nativeCopy';

/** A content that changed is sent once it stayed as it is for this long, or at once when the app is put away. */
export const CONTENT_SETTLES_MS = 10_000;

/** What the writer of "Recent files" knows when it writes an entry. */
export interface MirroredEntry {
  id: string;
  fileName: string;
  unsaved: boolean;
  /** A document with a password: nothing of it is kept unlocked. */
  locked: boolean;
  /** Larger than the app edits: there are no edits to lose. */
  tooLarge: boolean;
  /** Everything of the entry but the content. */
  meta: object;
  /** A number that stays the same for as long as the content does. */
  version: number;
  /** The content, asked for only when it has to travel. */
  read(): Promise<Uint8Array>;
  /** Set where the content is a native copy that is unchanged: then nothing is read for it. */
  copy?: NativeContent;
}

export interface DraftMirrorEvents {
  /** The draft holds this version of the content now; `content` is its fingerprint, which the draft records too. */
  kept?(id: string, version: number, content: string): void;
  /** There is no room to keep this document's edits. Said once for each document, while they are still on screen. */
  noRoom(fileName: string): void;
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;

export function createDraftMirror(store: DraftStore, events: DraftMirrorEvents) {
  /** The content each draft holds, so that it travels only when it changed. */
  const held = new Map<string, { version: number; content: string }>();
  const told = new Set<string>();
  /** The ids that have a draft, as far as this run knows: listed at the start, or written since. */
  const known = new Set<string>();
  /** Contents that changed and wait to settle. */
  const waiting = new Map<string, { entry: MirroredEntry; timer: ReturnType<typeof setTimeout> }>();
  /** False when the start could not read the drafts: then what they hold must not be dropped for a newer entry. */
  let mayDrop = true;
  // One after the other: an older state never lands on top of a newer one.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const turn = last.then(job);
    last = turn.catch(() => {});
    return turn;
  };

  const stopWaiting = (id: string) => {
    clearTimeout(waiting.get(id)?.timer);
    waiting.delete(id);
  };

  const forget = async (ids: string[]) => {
    ids.forEach(stopWaiting);
    ids.forEach((id) => held.delete(id));
    ids.forEach((id) => known.delete(id));
    ids.forEach((id) => told.delete(id));
    await store.drop(ids);
  };

  const send = async ({ id, fileName, meta, version, read, copy }: MirroredEntry) => {
    // After a start that could not read the drafts, one from before may be the only copy of older work: it is left
    // alone, and the entry carries what is new.
    if (!mayDrop && !held.has(id) && (await store.list()).some((draft) => draft.id === id)) return;
    const beside = (content: string) => JSON.stringify({ ...meta, draftContent: content });
    const whole = async () => {
      const sent = copy ?? (await read());
      const content = copy ? fingerprintOfCopy(copy) : await fingerprintBytes(sent as Uint8Array);
      await store.keep(id, beside(content), sent);
      return content;
    };
    try {
      const now = held.get(id);
      let content = now?.content;
      if (!content || now!.version !== version) {
        held.delete(id);
        content = await whole();
      } else {
        // The draft may be gone (the app's data was cleared): then, and only then, the content goes along again.
        await store.keep(id, beside(content), null).catch(async (error: unknown) => {
          if (codeOf(error) !== 'NO_CONTENT') throw error;
          content = await whole();
        });
      }
      held.set(id, { version, content });
      known.add(id);
      told.delete(id);
      events.kept?.(id, version, content);
    } catch (error) {
      if (codeOf(error) !== 'NO_SPACE') throw error;
      if (!told.has(id)) events.noRoom(fileName);
      told.add(id);
    }
  };

  const sendWaiting = (id: string): Promise<void> => {
    const due = waiting.get(id);
    if (!due) return Promise.resolve();
    stopWaiting(id);
    return inTurn(() => send(due.entry));
  };

  return {
    /** An entry was written: its draft follows. Rejects only for a fault other than a full device. */
    write(entry: MirroredEntry): Promise<void> {
      const { id } = entry;
      stopWaiting(id);
      if (!entry.unsaved || entry.locked || entry.tooLarge) {
        // Nothing to ask of the app where there is no draft, which is so at every page turned in a file without edits.
        return inTurn(() => (mayDrop && known.has(id) ? forget([id]) : Promise.resolve()));
      }
      // Changed pages: not at every step. The draft stays as it was meanwhile, content and what is beside it.
      if (held.has(id) && held.get(id)!.version !== entry.version) {
        const timer = setTimeout(() => {
          sendWaiting(id).catch((error: unknown) => console.warn('Could not keep a draft:', error));
        }, CONTENT_SETTLES_MS);
        waiting.set(id, { entry, timer });
        return Promise.resolve();
      }
      return inTurn(() => send(entry));
    },

    /** The app is being put away: what waits goes now. */
    async flush(): Promise<void> {
      await Promise.all([...waiting.keys()].map(sendWaiting));
    },

    /** The person let the work go (removed from the list), or a start found it stale. */
    drop: (ids: string[]): Promise<void> => inTurn(() => forget(ids)),

    /** The entry has another key now: so has its draft. */
    move: (id: string, to: string): Promise<void> => {
      const due = waiting.get(id);
      stopWaiting(id);
      return inTurn(async () => {
        const draft = (await store.list()).find((d) => d.id === id);
        const bytes = draft && (await store.read(id));
        if (draft && bytes) {
          await store.keep(to, draft.meta, bytes);
          known.add(to);
          await forget([id]);
        }
        if (due) await send({ ...due.entry, id: to });
      });
    },

    /** The drafts there are when the run starts. */
    know(ids: string[]): void {
      ids.forEach((id) => known.add(id));
    },

    keepEverything(): void {
      mayDrop = false;
    },
  };
}
