import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileNativePlatform } from '../../src/platform/mobileNative';
import { readPart, readWhole, type NativeContent } from '../../src/services/nativeCopy';
import { opening } from '../../src/services/opening';
import type { NativeDocument, NativeDocumentPlugin } from '../../src/platform/nativeDocument';
import type { OpenedFile } from '../../src/platform/types';

// The interface's store reads the browser's storage when it loads.
vi.mock('../../src/state/uiStore', () => ({
  showToast: vi.fn(),
  useUiStore: { getState: () => ({ lang: 'en' }) },
}));

const bytesOf = (length: number, seed = 1) => Uint8Array.from({ length }, (_, i) => (i * 31 + seed) % 256);

const fault = (code: string) => Object.assign(new Error(code), { code });

/**
 * Behaves like the native side: documents live behind refs, the page gets a copy behind a url that `release` deletes
 * (with the receipt, where one is still to come), stages must be filled to their announced size with pieces of at most 1 MB, and every call
 * can be made to fail.
 */
function fakeNative() {
  const files = new Map<string, { name: string; content: Uint8Array; writable: boolean }>();
  const copies = new Map<string, { ref: string; content: Uint8Array }>();
  const stages = new Map<string, { size: number; pieces: Uint8Array[] }>();
  /** Copies of documents that arrived by themselves: true once the page let go of them before the receipt. */
  const unconfirmed = new Map<string, boolean>();
  const waiting: { documents: NativeDocument[]; failed: string[] } = { documents: [], failed: [] };
  const fail = new Map<string, Error>();
  const log: string[] = [];
  const kept = new Map<string, string>();
  let listener: ((arrived: typeof waiting) => void) | null = null;
  let next = 0;

  const add = (ref: string, name: string, content: Uint8Array, writable = true) =>
    files.set(ref, { name, content, writable });

  const describeDocument = (ref: string): NativeDocument => {
    const file = files.get(ref)!;
    const url = `https://localhost/copy/${++next}`;
    copies.set(url, { ref, content: file.content.slice() });
    return {
      ref,
      name: file.name,
      size: file.content.length,
      sha256: createHash('sha256').update(file.content).digest('hex'),
      url,
      canOverwrite: file.writable,
      isLasting: true,
    };
  };

  const call = (name: string) => {
    log.push(name);
    const error = fail.get(name);
    if (error) throw error;
  };

  const content = (stage: string) => {
    const s = stages.get(stage);
    if (!s) throw fault('UNKNOWN_STAGE');
    const all = new Uint8Array(s.pieces.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const piece of s.pieces) {
      all.set(piece, at);
      at += piece.length;
    }
    if (all.length !== s.size) throw fault('FAILED');
    return all;
  };

  const native: NativeDocumentPlugin = {
    pick: async ({ multiple }) => {
      call(multiple ? 'pick several' : 'pick one');
      return { documents: [...files.keys()].map(describeDocument), failed: [] };
    },
    takeWaiting: async () => {
      call('takeWaiting');
      const documents = waiting.documents.splice(0);
      documents.forEach(({ url }) => unconfirmed.set(url, false));
      return { documents, failed: waiting.failed.splice(0) };
    },
    addListener: async (_event, callback) => {
      call('addListener');
      listener = callback;
      return { remove: async () => void (listener = null) };
    },
    reopen: async ({ ref }) => {
      call('reopen');
      return files.has(ref) ? { status: 'opened', document: describeDocument(ref) } : { status: 'missing' };
    },
    forget: async ({ refs }) => {
      call('forget');
      for (const ref of refs ?? [...files.keys()]) files.delete(ref);
    },
    received: async ({ url }) => {
      call('received');
      if (unconfirmed.get(url)) copies.delete(url);
      unconfirmed.delete(url);
    },
    release: async ({ url }) => {
      call('release');
      if (unconfirmed.has(url)) unconfirmed.set(url, true);
      else copies.delete(url);
    },
    beginStage: async ({ size }) => {
      call('beginStage');
      const stage = `stage-${++next}`;
      stages.set(stage, { size, pieces: [] });
      return { stage };
    },
    appendStage: async ({ stage, base64 }) => {
      call('appendStage');
      const piece = new Uint8Array(Buffer.from(base64, 'base64'));
      if (piece.length > 1024 * 1024) throw fault('FAILED');
      stages.get(stage)!.pieces.push(piece);
    },
    dropStage: async ({ stage }) => {
      call('dropStage');
      stages.delete(stage);
    },
    overwrite: async ({ stage, ref }) => {
      call('overwrite');
      const bytes = content(stage);
      const file = files.get(ref);
      if (!file?.writable) return { status: 'not-writable' };
      file.content = bytes;
      return { status: 'saved', document: describeDocument(ref) };
    },
    saveAs: async ({ stage, name }) => {
      call('saveAs');
      const ref = `ref-${++next}`;
      add(ref, name, content(stage));
      return { status: 'saved', document: describeDocument(ref) };
    },
    share: async ({ stage }) => {
      call('share');
      content(stage);
      return { status: 'shared' };
    },
    print: async ({ stage }) => {
      call('print');
      content(stage);
      return { status: 'printed' };
    },
    stageCopy: async ({ url }) => {
      call('stageCopy');
      const copy = copies.get(url);
      if (!copy) throw fault('NO_COPY');
      const stage = `stage-${++next}`;
      stages.set(stage, { size: copy.content.length, pieces: [copy.content] });
      return { stage };
    },
    keepDraft: async () => call('keepDraft'),
    drafts: async () => ({ drafts: [] }),
    dropDrafts: async () => call('dropDrafts'),
    openExternal: async () => call('openExternal'),
    pickImage: async () => {
      call('pickImage');
      const url = 'https://localhost/copy/picture';
      copies.set(url, { ref: 'picture', content: bytesOf(6, 3) });
      return { status: 'chosen', picture: { name: 'photo.jpg', url } };
    },
    keep: async ({ key, value }) => {
      call('keep');
      if (value === null) kept.delete(key);
      else kept.set(key, value);
    },
    kept: async ({ key }) => ({ value: kept.get(key) ?? null }),
  };

  return {
    native,
    files,
    copies,
    stages,
    waiting,
    fail,
    log,
    add,
    describeDocument,
    unconfirmed,
    arrive: (documents: NativeDocument[], failed: string[] = []) => {
      documents.forEach(({ url }) => unconfirmed.set(url, false));
      listener?.({ documents, failed });
    },
  };
}

let fake: ReturnType<typeof fakeNative>;
let platform: MobileNativePlatform;

beforeEach(() => {
  fake = fakeNative();
  platform = new MobileNativePlatform(fake.native);
  vi.stubGlobal('fetch', async (url: string, init?: { headers?: { Range?: string } }) => {
    const copy = fake.copies.get(url);
    if (!copy) return new Response(null, { status: 404 });
    const range = /bytes=(\d+)-(\d+)/.exec(init?.headers?.Range ?? '');
    return range
      ? new Response(copy.content.slice(Number(range[1]), Number(range[2]) + 1), { status: 206 })
      : new Response(copy.content.slice());
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('opening', () => {
  it.each([
    ['ios', {}, 'pick one'],
    ['ios', { several: true }, 'pick several'],
    ['android', {}, 'pick several'],
    ['android', { several: true }, 'pick several'],
  ])(
    'on %s opening with %o shows a picker that opens with one press (%s)',
    async (system, options, shown) => {
      vi.stubGlobal('window', { Capacitor: { getPlatform: () => system } });
      await platform.openFiles(options);
      vi.unstubAllGlobals();
      expect(fake.log).toContain(shown);
    }
  );

  it('hands over the picked documents, names them by their ref and keeps the copies until released', async () => {
    fake.add('a', 'a.pdf', bytesOf(10, 1));
    fake.add('b', 'b.pdf', bytesOf(20, 2), false);

    const opened = await platform.openFiles();

    expect(opened).toMatchObject([
      { bytes: { byteLength: 10 }, name: 'a.pdf', fullPath: 'a', lasting: true },
      { bytes: { byteLength: 20 }, name: 'b.pdf', fullPath: 'b', lasting: true },
    ]);
    const copies = (opened as OpenedFile[]).map((file) => file.bytes as NativeContent);
    expect(await readWhole(copies[0])).toEqual(bytesOf(10, 1));
    expect(await readPart(copies[1].url, 3, 8)).toEqual(bytesOf(20, 2).slice(3, 8));
    expect(copies[1].sha256).toBe(createHash('sha256').update(bytesOf(20, 2)).digest('hex'));
    expect(fake.copies.size).toBe(2);
    await Promise.all(copies.map((copy) => copy.release()));
    expect(fake.copies.size).toBe(0);
  });

  it('confirms each picked document once it is shown, so that it is not offered to a later page', async () => {
    fake.add('a', 'a.pdf', bytesOf(10));
    fake.add('b', 'b.pdf', bytesOf(10));

    const opened = await platform.openFiles();
    const receipts = () => fake.log.filter((c) => c === 'received');
    expect(receipts()).toHaveLength(0); // ended now, the page is still offered both

    for (const file of opened as OpenedFile[]) opening.done(file);

    await vi.waitFor(() => expect(receipts()).toHaveLength(2));
  });

  it('goes on with the others when one copy cannot be read, and says which', async () => {
    fake.add('a', 'a.pdf', bytesOf(10));
    fake.add('b', 'b.pdf', bytesOf(10));
    const gone = fake.describeDocument('a');
    fake.copies.delete(gone.url);
    fake.native.pick = async () => ({ documents: [gone, fake.describeDocument('b')], failed: ['c.pdf'] });
    const unreadable: string[] = [];
    platform.onExternalFileOpen(
      () => {},
      (name) => unreadable.push(name)
    );

    const opened = await platform.openFiles();

    expect(opened).toHaveLength(1);
    expect(unreadable).toEqual(['c.pdf', 'a.pdf']);
  });

  it('refuses a copy that is shorter than the document', async () => {
    fake.add('a', 'a.pdf', bytesOf(10));
    const document = fake.describeDocument('a');
    fake.copies.set(document.url, { ref: 'a', content: bytesOf(4) });
    fake.native.reopen = async () => ({ status: 'opened', document });

    await expect(platform.files.readAgain('a')).rejects.toThrow('4 of 10');
    expect(fake.copies.size).toBe(0);
  });

  it('reads the same document twice at once, each from its own copy', async () => {
    fake.add('a', 'a.pdf', bytesOf(10));

    const [first, second] = await Promise.all([
      platform.files.reopenFile('a'),
      platform.files.reopenFile('a'),
    ]);

    const [one, two] = [first, second].map((file) => (file as OpenedFile).bytes as NativeContent);
    expect(one.url).not.toBe(two.url);
    expect(fake.copies.size).toBe(2);
  });

  it('reads a document that arrives twice at once, and confirms each', async () => {
    fake.add('a', 'a.pdf', bytesOf(5));
    const got: OpenedFile[] = [];
    platform.onExternalFileOpen((file) => void got.push(file));
    await vi.waitFor(() => expect(fake.log).toContain('takeWaiting'));

    fake.arrive([fake.describeDocument('a'), fake.describeDocument('a')]);

    await vi.waitFor(() => expect(fake.log.filter((c) => c === 'received')).toHaveLength(2));
    expect(got).toHaveLength(2);
    expect(fake.copies.size).toBe(2);
  });

  it('confirms a document only when it was taken, and also one that cannot be read', async () => {
    fake.add('a', 'a.pdf', bytesOf(5));
    fake.add('b', 'b.pdf', bytesOf(5));
    const [shown, broken] = [fake.describeDocument('a'), fake.describeDocument('b')];
    fake.copies.delete(broken.url);
    let show: (() => void) | undefined;
    const failed: string[] = [];
    platform.onExternalFileOpen(
      () => new Promise<void>((resolve) => (show = resolve)),
      (name) => failed.push(name)
    );
    await vi.waitFor(() => expect(fake.log).toContain('takeWaiting'));

    fake.arrive([shown, broken]);

    await vi.waitFor(() => expect(show).toBeDefined());
    expect(fake.log).not.toContain('received');
    show!();
    await vi.waitFor(() => expect(fake.unconfirmed.size).toBe(0));
    expect(failed).toEqual(['b.pdf']);
    // The one that was taken is kept, to be read in parts; the other is let go.
    expect([...fake.copies.keys()]).toEqual([shown.url]);
  });

  it('gives each document that arrived once, waiting ones and later ones', async () => {
    fake.add('a', 'a.pdf', bytesOf(5, 1));
    fake.add('b', 'b.pdf', bytesOf(5, 2));
    fake.waiting.documents.push(fake.describeDocument('a'));
    fake.waiting.failed.push('broken.pdf');
    const got: OpenedFile[] = [];
    const failed: string[] = [];
    const first = platform.onExternalFileOpen(
      (file) => void got.push(file),
      (name) => failed.push(name)
    );
    await vi.waitFor(() => expect(got).toHaveLength(1));
    first();
    platform.onExternalFileOpen(
      (file) => void got.push(file),
      (name) => failed.push(name)
    );

    fake.arrive([fake.describeDocument('b')]);

    await vi.waitFor(() => expect(got).toHaveLength(2));
    expect(got.map((f) => f.name)).toEqual(['a.pdf', 'b.pdf']);
    expect(failed).toEqual(['broken.pdf']);
    expect(fake.log.filter((c) => c === 'takeWaiting')).toHaveLength(1);
    expect(fake.log.indexOf('addListener')).toBeLessThan(fake.log.indexOf('takeWaiting'));
  });
});

describe('saving', () => {
  const big = bytesOf(2_000_000, 7); // several pieces

  /** The channel that takes bytes, as the Android app offers it; `code` is its answer to every piece. */
  const offerChannel = (code = '') => {
    const pieces: number[] = [];
    const channel = {
      onmessage: null as ((answer: { data: string }) => void) | null,
      postMessage: (message: ArrayBuffer) => {
        const head = String.fromCharCode(...new Uint8Array(message, 0, Math.min(64, message.byteLength)));
        const name = [...fake.stages.keys()].find((key) => head.startsWith(key))!;
        const piece = new Uint8Array(message.slice(name.length));
        pieces.push(piece.length);
        if (!code) fake.stages.get(name)!.pieces.push(piece);
        queueMicrotask(() => channel.onmessage!({ data: `${name} ${code}` }));
      },
    };
    vi.stubGlobal('window', { namatStage: channel });
    return pieces;
  };

  it('hands the pieces over as bytes where the app offers that, and none as text', async () => {
    fake.add('a', 'a.pdf', bytesOf(5));
    const large = bytesOf(9_000_000, 3);
    const pieces = offerChannel();

    await platform.saveOverwrite(large, { desktopFilePath: 'a' }, 'a.pdf');
    vi.unstubAllGlobals();

    expect(pieces).toEqual([4_194_304, 4_194_304, 611_392]);
    expect(fake.log).not.toContain('appendStage');
    expect(Buffer.from(fake.files.get('a')!.content).equals(Buffer.from(large))).toBe(true);
  });

  it('a piece that is refused on that way fails the save with its code', async () => {
    fake.add('a', 'a.pdf', bytesOf(5));
    offerChannel('NO_SPACE');

    await expect(platform.saveOverwrite(big, { desktopFilePath: 'a' }, 'a.pdf')).rejects.toMatchObject({
      code: 'NO_SPACE',
    });
    vi.unstubAllGlobals();

    expect(fake.log).not.toContain('overwrite');
    expect(fake.stages.size).toBe(0);
  });

  it('writes into the original, in pieces, and drops the stage', async () => {
    fake.add('a', 'a.pdf', bytesOf(5));

    const result = await platform.saveOverwrite(big, { desktopFilePath: 'a' }, 'a.pdf');

    expect(result).toEqual({ status: 'saved', how: 'overwrite', lasting: true });
    expect(fake.files.get('a')!.content).toEqual(big);
    expect(fake.log.filter((c) => c === 'appendStage')).toHaveLength(3);
    expect(fake.stages.size).toBe(0);
    expect(fake.copies.size).toBe(0);
  });

  it('says when the sender does not let us write', async () => {
    fake.add('a', 'a.pdf', bytesOf(5), false);

    expect(await platform.saveOverwrite(big, { desktopFilePath: 'a' }, 'a.pdf')).toEqual({
      status: 'not-writable',
    });
    expect(fake.files.get('a')!.content).toEqual(bytesOf(5));
    expect(fake.stages.size).toBe(0);
  });

  it.each(['appendStage', 'overwrite'])(
    'leaves the original and no stage behind when %s fails',
    async (step) => {
      fake.add('a', 'a.pdf', bytesOf(5));
      fake.fail.set(step, fault('NO_SPACE'));

      await expect(platform.saveOverwrite(big, { desktopFilePath: 'a' }, 'a.pdf')).rejects.toMatchObject({
        code: 'NO_SPACE',
      });
      expect(fake.files.get('a')!.content).toEqual(bytesOf(5));
      expect(fake.stages.size).toBe(0);
    }
  );

  it('asks for a place when the document has none, and remembers the place of a PDF', async () => {
    const result = await platform.saveOverwrite(bytesOf(9), {}, 'new.pdf');

    expect(result).toMatchObject({ status: 'saved', how: 'picker', name: 'new.pdf' });
    expect(fake.files.get((result as { fullPath: string }).fullPath)!.content).toEqual(bytesOf(9));
  });

  it('does not take a picture for a place to save the document into', async () => {
    const result = await platform.download(bytesOf(9), 'page.png');

    expect(result).toMatchObject({ status: 'saved', fullPath: undefined });
  });

  it('answers cancelled when the user went back from the dialog', async () => {
    fake.native.saveAs = async () => ({ status: 'cancelled' });

    expect(await platform.saveAs(bytesOf(3), 'a.pdf')).toEqual({ status: 'cancelled' });
    expect(fake.stages.size).toBe(0);
  });

  it('shares and prints through a stage that is dropped afterwards', async () => {
    expect(await platform.shareFile(bytesOf(3), 'a')).toBe('shared');
    expect(await platform.print(bytesOf(3))).toBe('done');
    expect(fake.stages.size).toBe(0);
  });
});

describe('files of earlier sessions', () => {
  it('opens one again, says when it is missing, and forgets', async () => {
    fake.add('a', 'a.pdf', bytesOf(4));

    expect(await platform.files.readAgain('a')).toEqual(bytesOf(4));
    expect(await platform.files.fingerprintOf!('a')).toMatch(/^4-[0-9a-f]{12}$/);
    expect(fake.copies.size).toBe(0);
    expect(await platform.files.reopenFile('a')).toMatchObject({
      bytes: { byteLength: 4 },
      name: 'a.pdf',
      fullPath: 'a',
      lasting: true,
    });
    await platform.files.forgetFiles(['a']);
    expect(await platform.files.reopenFile('a')).toBe('missing');
    await expect(platform.files.readAgain('a')).rejects.toThrow();
  });
});

describe('a draft of a copy', () => {
  const draft = async () => {
    fake.add('a', 'a.pdf', bytesOf(10));
    const [file] = (await platform.openFiles()) as OpenedFile[];
    fake.log.length = 0;
    return file.bytes as NativeContent;
  };

  it('is made by the native side, without a piece through the page', async () => {
    await platform.mobile.drafts.keep('id', '{}', await draft());

    expect(fake.log).toEqual(['stageCopy', 'keepDraft', 'dropStage']);
    expect(fake.stages.size).toBe(0);
  });

  it.each(['UNIMPLEMENTED', 'NO_COPY'])(
    'goes through the page where that is refused with %s',
    async (code) => {
      const copy = await draft();
      fake.fail.set('stageCopy', fault(code));

      await platform.mobile.drafts.keep('id', '{}', copy);

      expect(fake.log).toEqual(['stageCopy', 'beginStage', 'appendStage', 'keepDraft', 'dropStage']);
      expect(fake.stages.size).toBe(0);
    }
  );

  it('keeps any other refusal a refusal', async () => {
    const copy = await draft();
    fake.fail.set('stageCopy', fault('NO_SPACE'));

    await expect(platform.mobile.drafts.keep('id', '{}', copy)).rejects.toMatchObject({ code: 'NO_SPACE' });
    expect(fake.log).toEqual(['stageCopy']);
  });
});

describe('what only a phone does', () => {
  it('reads the picture that was picked and lets its copy go', async () => {
    expect(await platform.mobile.pickImage()).toEqual({ bytes: bytesOf(6, 3), name: 'photo.jpg' });
    expect(fake.copies.size).toBe(0);
    fake.native.pickImage = async () => ({ status: 'cancelled' });
    expect(await platform.mobile.pickImage()).toBeNull();
  });

  it('keeps small texts and says when it could not', async () => {
    await platform.mobile.keep('k', 'v');
    expect(await platform.mobile.kept('k')).toBe('v');
    await platform.mobile.keep('k', null);
    expect(await platform.mobile.kept('k')).toBeNull();
    fake.fail.set('keep', fault('NO_SPACE'));
    await expect(platform.mobile.keep('k', 'v')).rejects.toMatchObject({ code: 'NO_SPACE' });
  });

  it("tells the look to the app and to Capacitor's own part for the bars", async () => {
    const said: unknown[] = [];
    vi.stubGlobal('window', {
      Capacitor: { Plugins: { SystemBars: { setStyle: async (o: unknown) => void said.push(o) } } },
    });
    const native = { ...fake.native, setAppearance: async (o: unknown) => void said.push(o) };
    await new MobileNativePlatform(native).mobile.setAppearance(true);
    expect(said).toEqual([{ dark: true }, { style: 'DARK' }]);
  });

  it('leaves "back" to the system until the interface has something to close', async () => {
    const switched: boolean[] = [];
    const listeners: (() => void)[] = [];
    vi.stubGlobal('window', {
      Capacitor: {
        Plugins: {
          App: {
            addListener: async (_event: string, listener: () => void) => {
              listeners.push(listener);
              return { remove: async () => void listeners.splice(listeners.indexOf(listener), 1) };
            },
            toggleBackButtonHandler: async ({ enabled }: { enabled: boolean }) => void switched.push(enabled),
          },
        },
      },
    });
    const phone = new MobileNativePlatform(fake.native);
    let backs = 0;
    const stop = phone.mobile.onBack(() => backs++);
    phone.mobile.setCanGoBack(true);
    listeners.forEach((listener) => listener());
    stop();

    await vi.waitFor(() => expect(listeners).toHaveLength(0));
    expect(switched).toEqual([false, true]);
    expect(backs).toBe(1);
  });
});
