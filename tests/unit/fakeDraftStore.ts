import type { DraftStore } from '../../src/platform/types';

/** Behaves like the native drafts: content may be left out only when there is one; room is limited. */
export function fakeStore() {
  const drafts = new Map<string, { meta: string; bytes: Uint8Array }>();
  /** The size of each content sent; null where only what is beside it was. */
  const sent: (number | null)[] = [];
  const state = { full: false, broken: false, unlisted: false };
  const store: DraftStore = {
    keep: async (id, meta, bytes) => {
      if (state.broken) throw Object.assign(new Error('broken'), { code: 'FAILED' });
      const content = bytes ?? drafts.get(id)?.bytes;
      if (!content) throw Object.assign(new Error('no content'), { code: 'NO_CONTENT' });
      if (state.full) throw Object.assign(new Error('full'), { code: 'NO_SPACE' });
      sent.push(bytes ? bytes.length : null);
      drafts.set(id, { meta, bytes: content });
    },
    drop: async (ids) => ids.forEach((id) => drafts.delete(id)),
    list: async () => {
      if (state.unlisted) throw new Error('cannot list');
      return [...drafts].map(([id, d]) => ({ id, meta: d.meta }));
    },
    read: async (id) => drafts.get(id)?.bytes,
  };
  return { store, drafts, sent, state };
}
