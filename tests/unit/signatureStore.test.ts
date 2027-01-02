import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ORDER_KEY, signatureStore } from '../../src/mobile/signatureStore';
import { cleanPicture, SIGNATURE_PICTURE } from '../../src/services/cleanPicture';
import { signatureList } from '../../src/services/signatureList';

// Drawing needs a browser. That a large picture comes out small enough is tried in tests/e2e/picture-privacy.spec.ts.
vi.mock('../../src/services/cleanPicture', async (original) => ({
  ...(await original<typeof import('../../src/services/cleanPicture')>()),
  cleanPicture: vi.fn(async () => 'small'),
}));

const web = new Map<string, string>();
const app = new Map<string, string>();
const shell = {
  keep: vi.fn(async (key: string, value: string | null) => {
    if (value && value.length > 1024 * 1024) throw new Error('TOO_LARGE');
    if (value === null) app.delete(key);
    else app.set(key, value);
  }),
  kept: vi.fn(async (key: string) => app.get(key) ?? null),
};
const keyOf = (value: string) => [...app].find(([key, v]) => v === value && key !== ORDER_KEY)?.[0];
const large = 'x'.repeat(3_000_000);

beforeEach(() => {
  web.clear();
  app.clear();
  shell.keep.mockClear();
  vi.mocked(cleanPicture).mockClear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => web.get(key) ?? null,
    setItem: (key: string, value: string) => void web.set(key, value),
    removeItem: (key: string) => void web.delete(key),
  });
});

describe('signatureStore', () => {
  it('keeps each signature under a key that stays, and their order beside them', async () => {
    const store = signatureStore(shell);
    await store.save(['a', 'b']);
    const [a, b] = [keyOf('a'), keyOf('b')];
    await store.save(['c', 'a', 'b']);
    expect([keyOf('a'), keyOf('b')]).toEqual([a, b]);
    await store.save(['b', 'c']);
    expect(keyOf('a')).toBeUndefined();
    expect(await signatureStore(shell).load()).toEqual(['b', 'c']);
  });

  it('loses no kept signature wherever the app ends while saving', async () => {
    for (const writes of [0, 1, 2]) {
      app.clear();
      shell.keep.mockClear();
      const store = signatureStore(shell);
      await store.save(['a', 'b', 'c', 'd']);
      const write = shell.keep.getMockImplementation()!;
      let done = 0;
      shell.keep.mockImplementation(async (key, value) => {
        if (done++ >= writes) throw new Error('the app ended');
        await write(key, value);
      });
      // A new one comes, the oldest goes.
      await expect(store.save(['e', 'a', 'b', 'c'])).rejects.toThrow('the app ended');
      shell.keep.mockImplementation(write);
      const after = await signatureStore(shell).load();
      expect(after).toEqual(writes < 2 ? ['a', 'b', 'c', 'd'] : ['e', 'a', 'b', 'c']);
    }
  });

  it('removes at the next reading one that no list names, as after an end between the two', async () => {
    app.set('signature.0', 'named');
    app.set('signature.1', 'written, and the app ended before the list was');
    app.set(ORDER_KEY, '["signature.0"]');
    expect(await signatureStore(shell).load()).toEqual(['named']);
    expect([...app.keys()].sort()).toEqual(['signature.0', ORDER_KEY].sort());
  });

  it('moves the signatures of the web storage over once', async () => {
    await signatureStore(shell).save(['kept']);
    web.set('namat_saved_signatures', '["new"]');
    web.set('uts_pdf_saved_signatures', '["older"]');
    expect(await signatureStore(shell).load()).toEqual(['kept', 'new', 'older']);
    expect(web.size).toBe(0);
    expect(await signatureStore(shell).load()).toEqual(['kept', 'new', 'older']);
  });

  it('makes one that is too large to keep smaller first', async () => {
    web.set('namat_saved_signatures', JSON.stringify([large]));
    expect(await signatureStore(shell).load()).toEqual(['small']);
    expect(cleanPicture).toHaveBeenCalledWith(large, SIGNATURE_PICTURE);
    expect(web.size).toBe(0);
  });

  it('leaves in the web storage what cannot be made small enough, and moves the rest', async () => {
    vi.mocked(cleanPicture).mockRejectedValueOnce(new Error('unreadable'));
    web.set('namat_saved_signatures', JSON.stringify([large, 'mine']));
    expect(await signatureStore(shell).load()).toEqual(['mine']);
    expect(web.get('namat_saved_signatures')).toContain(large);
  });

  it('leaves the web storage as it is when the app cannot write them', async () => {
    web.set('namat_saved_signatures', '["mine"]');
    shell.keep.mockRejectedValueOnce(new Error('NO_SPACE'));
    await expect(signatureStore(shell).load()).rejects.toThrow('NO_SPACE');
    expect(web.get('namat_saved_signatures')).toBe('["mine"]');
  });
});

describe('signatureList', () => {
  it('writes nothing over signatures that could not be read, and reads again first', async () => {
    await signatureStore(shell).save(['a', 'b']);
    shell.keep.mockClear();
    const list = signatureList(signatureStore(shell));
    shell.kept.mockRejectedValueOnce(new Error('not now'));
    await expect(list.load()).rejects.toThrow('not now');
    shell.kept.mockRejectedValueOnce(new Error('still not'));
    await expect(list.change((current) => ['new', ...current])).rejects.toThrow('still not');
    expect(shell.keep).not.toHaveBeenCalled();
    expect(await list.change((current) => ['new', ...current])).toEqual(['new', 'a', 'b']);
  });

  it('lets one change follow the other, whoever asks', async () => {
    const store = signatureStore(shell);
    const [one, other] = [signatureList(store), signatureList(store)];
    await Promise.all([one.change((c) => ['a', ...c]), other.change((c) => ['b', ...c])]);
    expect(await signatureStore(shell).load()).toEqual(['b', 'a']);
  });
});
