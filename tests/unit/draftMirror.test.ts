import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDraftMirror, type DraftStore, type MirroredEntry } from '../../src/services/draftMirror';

/** Behaves like the native drafts: content may be left out only when there is one; room is limited. */
function fakeStore() {
  const drafts = new Map<string, { meta: string; bytes: Uint8Array; changedAt: number }>();
  const sent: (number | null)[] = [];
  let clock = 0;
  const state = { full: false, broken: false };
  const store: DraftStore = {
    keep: async (id, meta, bytes) => {
      if (state.broken) throw Object.assign(new Error('broken'), { code: 'FAILED' });
      const content = bytes ?? drafts.get(id)?.bytes;
      if (!content) throw Object.assign(new Error('no content'), { code: 'NO_CONTENT' });
      if (state.full) throw Object.assign(new Error('full'), { code: 'NO_SPACE' });
      sent.push(bytes ? bytes.length : null);
      drafts.set(id, { meta, bytes: content, changedAt: ++clock });
    },
    drop: async (ids) => ids.forEach((id) => drafts.delete(id)),
    list: async () => [...drafts].map(([id, d]) => ({ id, meta: d.meta, changedAt: d.changedAt })),
  };
  return { store, drafts, sent, state };
}

const content = new Uint8Array([1, 2, 3]);
const entry = (more: Partial<MirroredEntry> = {}): MirroredEntry => ({
  id: 'a',
  fileName: 'a.pdf',
  unsaved: true,
  locked: false,
  tooLarge: false,
  meta: '{"page":1}',
  bytes: content,
  ...more,
});

let fake: ReturnType<typeof fakeStore>;
let noRoom: ReturnType<typeof vi.fn<(name: string) => void>>;
let mirror: ReturnType<typeof createDraftMirror>;

beforeEach(() => {
  fake = fakeStore();
  noRoom = vi.fn<(name: string) => void>();
  mirror = createDraftMirror(fake.store, { noRoom });
});

describe('the draft of an entry', () => {
  it('sends the content once, then only what is beside it, and the content again when it changed', async () => {
    await mirror.write(entry());
    await mirror.write(entry({ meta: '{"page":2}' }));
    await mirror.write(entry({ bytes: new Uint8Array([4, 5]) }));

    expect(fake.sent).toEqual([3, null, 2]);
    expect(fake.drafts.get('a')!.meta).toBe('{"page":1}');
  });

  it('sends the content again when the draft lost it', async () => {
    await mirror.write(entry());
    fake.drafts.clear();

    await mirror.write(entry());

    expect(fake.drafts.get('a')!.bytes).toEqual(content);
  });

  it('does not send the content again when writing what is beside it fails for another reason', async () => {
    await mirror.write(entry());
    fake.state.full = true;
    await mirror.write(entry({ meta: 'longer' }));
    fake.state.full = false;
    fake.state.broken = true;
    await expect(mirror.write(entry())).rejects.toThrow('broken');

    expect(fake.sent).toEqual([3]);
    expect(noRoom).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['saved or given up', { unsaved: false }],
    ['with a password', { locked: true }],
    ['too large to edit', { tooLarge: true }],
  ])('is not there for a document %s', async (_what, more) => {
    await mirror.write(entry());

    await mirror.write(entry(more));

    expect(fake.drafts.size).toBe(0);
  });

  it('is dropped when the entry is removed, and starts over with its content afterwards', async () => {
    await mirror.write(entry());
    await mirror.drop(['a']);
    await mirror.write(entry());

    expect(fake.sent).toEqual([3, 3]);
  });

  it('keeps the order of writes that are asked for at once', async () => {
    await Promise.all([mirror.write(entry({ meta: '1' })), mirror.write(entry({ meta: '2' }))]);

    expect(fake.drafts.get('a')!.meta).toBe('2');
  });

  it('tells once for each document that there is no room, and again after it fitted in between', async () => {
    fake.state.full = true;
    await mirror.write(entry());
    await mirror.write(entry());
    await mirror.write(entry({ id: 'b', fileName: 'b.pdf' }));
    expect(noRoom.mock.calls).toEqual([['a.pdf'], ['b.pdf']]);

    fake.state.full = false;
    await mirror.write(entry());
    fake.state.full = true;
    await mirror.write(entry({ meta: 'new', bytes: new Uint8Array(9) }));

    expect(noRoom).toHaveBeenCalledTimes(3);
  });

  it('passes on any other fault, and goes on afterwards', async () => {
    fake.state.broken = true;
    await expect(mirror.write(entry())).rejects.toThrow('broken');
    fake.state.broken = false;

    await mirror.write(entry());

    expect(fake.drafts.size).toBe(1);
  });
});

describe('after the system ended the app', () => {
  it('names the drafts whose work "Recent files" does not hold', async () => {
    for (const id of ['gone', 'older', 'clean', 'current']) await mirror.write(entry({ id }));

    const lost = await mirror.lost([
      { id: 'older', writtenAt: 0 },
      // saved after its draft was written: the draft was left behind and must not bring the edits back
      { id: 'clean', writtenAt: 100 },
      { id: 'current', writtenAt: 100 },
    ]);

    expect(lost.map((draft) => draft.id)).toEqual(['gone', 'older']);
  });
});
