import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SIGNATURE_KEYS, signatureStore } from '../../src/mobile/signatureStore';

const web = new Map<string, string>();
const app = new Map<string, string>();
const shell = {
  keep: vi.fn(async (key: string, value: string | null) => {
    if (value === null) app.delete(key);
    else app.set(key, value);
  }),
  kept: async (key: string) => app.get(key) ?? null,
};

beforeEach(() => {
  web.clear();
  app.clear();
  shell.keep.mockClear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => web.get(key) ?? null,
    setItem: (key: string, value: string) => void web.set(key, value),
    removeItem: (key: string) => void web.delete(key),
  });
});

describe('signatureStore', () => {
  it('keeps each signature under a key of its own and removes what is no longer there', async () => {
    const store = signatureStore(shell);
    await store.save(['a', 'b']);
    expect([...app]).toEqual([
      [SIGNATURE_KEYS[0], 'a'],
      [SIGNATURE_KEYS[1], 'b'],
    ]);
    await store.save(['b']);
    expect(await store.load()).toEqual(['b']);
  });

  it('moves the signatures of the web storage over once', async () => {
    web.set('namat_saved_signatures', '["new"]');
    web.set('uts_pdf_saved_signatures', '["older"]');
    app.set(SIGNATURE_KEYS[0], 'kept');
    expect(await signatureStore(shell).load()).toEqual(['kept', 'new', 'older']);
    expect(web.size).toBe(0);
    expect(await signatureStore(shell).load()).toEqual(['kept', 'new', 'older']);
  });

  it('leaves the web storage as it is when the app cannot write them', async () => {
    web.set('namat_saved_signatures', '["mine"]');
    shell.keep.mockRejectedValueOnce(new Error('NO_SPACE'));
    await expect(signatureStore(shell).load()).rejects.toThrow('NO_SPACE');
    expect(web.get('namat_saved_signatures')).toBe('["mine"]');
  });
});
