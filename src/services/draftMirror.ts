/**
 * The phone apps' second, durable copy of unsaved work: a native draft for each entry of "Recent files" that has edits
 * not saved yet, under the entry's own id. The page reads only "Recent files"; this mirrors what its one writer writes,
 * because the system may empty the web view's storage.
 */

/** The native drafts, as far as the mirror uses them. */
export interface DraftStore {
  /** `bytes` null: the content stays and only `meta` is replaced; rejects with `NO_CONTENT` when there is none yet. */
  keep(id: string, meta: string, bytes: Uint8Array | null): Promise<void>;
  drop(ids: string[]): Promise<void>;
  list(): Promise<{ id: string; meta: string; changedAt: number }[]>;
}

/** What the writer of "Recent files" knows when it writes an entry. */
export interface MirroredEntry {
  id: string;
  fileName: string;
  unsaved: boolean;
  /** A document with a password: nothing of it is kept unlocked. */
  locked: boolean;
  /** Larger than the app edits: there are no edits to lose. */
  tooLarge: boolean;
  /** Everything of the entry but the content, as JSON. */
  meta: string;
  /** The content; the same object for as long as it did not change. */
  bytes: Uint8Array;
}

export interface DraftMirrorEvents {
  /** There is no room to keep this document's edits. Said once for each document, while they are still on screen. */
  noRoom(fileName: string): void;
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;

export function createDraftMirror(store: DraftStore, events: DraftMirrorEvents) {
  // A number for each content, not the content itself: the mirror must not keep documents in memory.
  const numbers = new WeakMap<Uint8Array, number>();
  let count = 0;
  const numberOf = (bytes: Uint8Array) => {
    if (!numbers.has(bytes)) numbers.set(bytes, ++count);
    return numbers.get(bytes)!;
  };
  /** The number of the content each draft holds now, so that it travels only when it changed. */
  const held = new Map<string, number>();
  const told = new Set<string>();
  // One after the other: an older state never lands on top of a newer one.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const turn = last.then(job);
    last = turn.catch(() => {});
    return turn;
  };

  const forget = async (ids: string[]) => {
    ids.forEach((id) => held.delete(id));
    ids.forEach((id) => told.delete(id));
    await store.drop(ids);
  };

  const keep = async ({ id, meta, bytes }: MirroredEntry) => {
    const content = numberOf(bytes);
    if (held.get(id) !== content) {
      held.delete(id);
      await store.keep(id, meta, bytes);
    } else {
      // The draft may be gone (the app's data was cleared): then, and only then, the content goes along again.
      await store.keep(id, meta, null).catch((error: unknown) => {
        if (codeOf(error) !== 'NO_CONTENT') throw error;
        return store.keep(id, meta, bytes);
      });
    }
    held.set(id, content);
  };

  return {
    /** An entry was written: its draft follows. Rejects only for a fault other than a full device. */
    write: (entry: MirroredEntry): Promise<void> =>
      inTurn(async () => {
        if (!entry.unsaved || entry.locked || entry.tooLarge) return forget([entry.id]);
        try {
          await keep(entry);
          told.delete(entry.id);
        } catch (error) {
          if (codeOf(error) !== 'NO_SPACE') throw error;
          if (!told.has(entry.id)) events.noRoom(entry.fileName);
          told.add(entry.id);
        }
      }),

    /** Saved, given up, or removed from the list. */
    drop: (ids: string[]): Promise<void> => inTurn(() => forget(ids)),

    /**
     * At the start: the drafts whose work "Recent files" does not hold, because the entry is gone or older. Their
     * entries are to be rebuilt from them. An entry written after the draft has the last word, also when it says
     * "saved": the draft was left behind.
     */
    lost: (entries: { id: string; writtenAt: number }[]) =>
      inTurn(async () => {
        const writtenAt = new Map(entries.map((entry) => [entry.id, entry.writtenAt]));
        return (await store.list()).filter((draft) => (writtenAt.get(draft.id) ?? -1) < draft.changedAt);
      }),
  };
}
