import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_SETTLES_MS, createDraftMirror, type MirroredEntry } from '../../src/services/draftMirror';
import { fakeStore } from './fakeDraftStore';

const content = new Uint8Array([1, 2, 3]);
const read = vi.fn(async () => content);
const entry = (more: Partial<MirroredEntry> = {}): MirroredEntry => ({
  id: 'a',
  fileName: 'a.pdf',
  unsaved: true,
  locked: false,
  tooLarge: false,
  meta: { page: 1 },
  version: 1,
  read,
  ...more,
});
const changedPages = { version: 2, meta: { page: 9 }, read: async () => new Uint8Array(5) };

let fake: ReturnType<typeof fakeStore>;
let noRoom: ReturnType<typeof vi.fn<(name: string) => void>>;
let mirror: ReturnType<typeof createDraftMirror>;

beforeEach(() => {
  vi.useFakeTimers();
  read.mockClear();
  fake = fakeStore();
  noRoom = vi.fn<(name: string) => void>();
  mirror = createDraftMirror(fake.store, { noRoom });
});
afterEach(() => void vi.useRealTimers());

const metaOf = (id: string) => JSON.parse(fake.drafts.get(id)!.meta);

describe('the draft of an entry', () => {
  it('says which content it holds, in the draft and to the list, once it holds it', async () => {
    const kept = vi.fn();
    mirror = createDraftMirror(fake.store, { noRoom, kept });
    fake.state.full = true;
    await mirror.write(entry());
    expect(kept).not.toHaveBeenCalled();

    fake.state.full = false;
    await mirror.write(entry());
    await mirror.write(entry({ meta: { page: 2 } }));

    const content_ = metaOf('a').draftContent;
    expect(content_).toMatch(/^3-/);
    expect(kept.mock.calls).toEqual([
      ['a', 1, content_],
      ['a', 1, content_],
    ]);
  });

  it('asks for the content once, then sends only what is beside it', async () => {
    await mirror.write(entry());
    await mirror.write(entry({ meta: { page: 2 } }));

    expect(fake.sent).toEqual([3, null]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(metaOf('a').page).toBe(2);
  });

  it('sends changed pages only once they stayed as they are for a while, the old draft standing meanwhile', async () => {
    await mirror.write(entry());
    await mirror.write(entry(changedPages));
    await vi.advanceTimersByTimeAsync(CONTENT_SETTLES_MS - 1);
    await mirror.write(entry(changedPages));
    await vi.advanceTimersByTimeAsync(CONTENT_SETTLES_MS - 1);

    expect(fake.sent).toEqual([3]);
    expect(metaOf('a').page).toBe(1);

    await vi.advanceTimersByTimeAsync(1);
    // the fingerprint of the content is computed off the test's clock
    await vi.waitFor(() => expect(fake.sent).toEqual([3, 5]));
  });

  it('sends them at once when the app is put away', async () => {
    await mirror.write(entry());
    await mirror.write(entry(changedPages));

    await mirror.flush();

    expect(fake.sent).toEqual([3, 5]);
    await vi.advanceTimersByTimeAsync(CONTENT_SETTLES_MS);
    expect(fake.sent).toEqual([3, 5]);
  });

  it('sends the content again when the draft lost it', async () => {
    await mirror.write(entry());
    fake.drafts.clear();

    await mirror.write(entry());

    expect(fake.drafts.get('a')!.bytes).toEqual(content);
  });

  it('does not send the content again when writing what is beside it fails for another reason', async () => {
    await mirror.write(entry());
    fake.state.broken = true;
    await expect(mirror.write(entry())).rejects.toThrow('broken');
    expect(fake.sent).toEqual([3]);
  });

  it.each([
    ['saved or given up', { unsaved: false }],
    ['with a password', { locked: true }],
    ['too large to edit', { tooLarge: true }],
  ])('is not there for a document %s', async (_what, more) => {
    await mirror.write(entry());
    await mirror.write(entry(changedPages));

    await mirror.write(entry(more));
    await vi.advanceTimersByTimeAsync(CONTENT_SETTLES_MS);

    expect(fake.drafts.size).toBe(0);
  });

  it('is kept whatever the entry says after a start that could not read the drafts, until the person removes it', async () => {
    fake.drafts.set('a', { meta: 'before', bytes: content });
    mirror.keepEverything();

    await mirror.write(entry({ unsaved: false }));
    await mirror.write(entry({ meta: { page: 7 }, version: 7 }));
    expect(fake.drafts.get('a')!.meta).toBe('before');
    expect(fake.sent).toEqual([]);
    // where there was none, the work is kept as ever
    await mirror.write(entry({ id: 'b' }));
    expect(fake.drafts.has('b')).toBe(true);
    await mirror.drop(['b']);

    await mirror.drop(['a']);
    expect(fake.drafts.size).toBe(0);
  });

  it('asks nothing of the app for an entry that never had a draft', async () => {
    const drop = vi.spyOn(fake.store, 'drop');

    await mirror.write(entry({ unsaved: false }));
    await mirror.write(entry({ unsaved: false, meta: { page: 2 } }));
    expect(drop).not.toHaveBeenCalled();

    mirror.know(['a']);
    await mirror.write(entry({ unsaved: false }));
    await mirror.write(entry({ unsaved: false }));
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it('follows its entry to another key', async () => {
    await mirror.write(entry());

    await mirror.move('a', 'b');

    expect([...fake.drafts.keys()]).toEqual(['b']);
    expect(fake.drafts.get('b')!.bytes).toEqual(content);
  });

  it('keeps the order of writes that are asked for at once', async () => {
    await Promise.all([
      mirror.write(entry({ meta: { page: 1 } })),
      mirror.write(entry({ meta: { page: 2 } })),
    ]);

    expect(metaOf('a').page).toBe(2);
  });

  it('tells once for each document that there is no room, and again after it fitted in between', async () => {
    fake.state.full = true;
    await mirror.write(entry());
    await mirror.write(entry());
    fake.state.full = false;
    await mirror.write(entry());
    fake.state.full = true;
    await mirror.write(entry());

    expect(noRoom.mock.calls).toEqual([['a.pdf'], ['a.pdf']]);
  });
});

describe('the draft of an unchanged native copy', () => {
  const copy = { url: 'u', byteLength: 3, sha256: 'ab'.repeat(32), release: async () => {} };

  it('hands the copy over and reads nothing, also for the fingerprint', async () => {
    const keep = vi.spyOn(fake.store, 'keep');
    await mirror.write(entry({ copy }));

    expect(keep).toHaveBeenCalledWith('a', expect.any(String), copy);
    expect(read).not.toHaveBeenCalled();
    expect(JSON.parse(keep.mock.calls[0][1]).draftContent).toBe(`3-${'ab'.repeat(6)}`);
  });
});
