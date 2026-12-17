import { afterEach, describe, expect, it, vi } from 'vitest';
import { fingerprintBytes, makeRecentFileId } from '../../src/services/fileFingerprint';

const bytesOf = (...n: number[]) => new Uint8Array(n);

afterEach(() => vi.unstubAllGlobals());

describe('fingerprintBytes', () => {
  it('is the same for the same bytes and different for different bytes of the same size', async () => {
    const a = await fingerprintBytes(bytesOf(1, 2, 3, 4));
    expect(await fingerprintBytes(bytesOf(1, 2, 3, 4))).toBe(a);
    expect(await fingerprintBytes(bytesOf(1, 2, 3, 5))).not.toBe(a);
    expect(a.startsWith('4-')).toBe(true); // size first
  });

  it('notices a change anywhere in a large file, not just at the ends', async () => {
    const big = new Uint8Array(3 * 1024 * 1024).map((_, i) => i % 251);
    const edited = big.slice();
    edited[1_500_000] ^= 0xff;
    expect(await fingerprintBytes(edited)).not.toBe(await fingerprintBytes(big));
  });

  it('still tells files apart when Web Crypto is not available (sampled hash)', async () => {
    vi.stubGlobal('crypto', undefined);
    const big = new Uint8Array(600_000).map((_, i) => (i * 7) % 256);
    const other = big.slice();
    other[599_999] ^= 0xff; // the fallback samples the start, the end and a spread of the middle
    const a = await fingerprintBytes(big);
    expect(await fingerprintBytes(big)).toBe(a);
    expect(await fingerprintBytes(other)).not.toBe(a);
    expect(await fingerprintBytes(bytesOf(1, 2, 3))).toMatch(/^3-[0-9a-f]{8}$/);
  });
});

describe('makeRecentFileId', () => {
  it('uses the path on disk when there is one', async () => {
    expect(await makeRecentFileId({ desktopFilePath: 'C:\\docs\\a.pdf', fileName: 'a.pdf', bytes: bytesOf(1) })).toBe(
      'C:\\docs\\a.pdf'
    );
  });

  it('gives two different files with the same name different ids, and the same file the same id', async () => {
    const a = await makeRecentFileId({ fileName: 'document.pdf', bytes: bytesOf(1, 2, 3) });
    const b = await makeRecentFileId({ fileName: 'document.pdf', bytes: bytesOf(9, 9, 9) });
    expect(a).not.toBe(b);
    expect(await makeRecentFileId({ fileName: 'document.pdf', bytes: bytesOf(1, 2, 3) })).toBe(a);
    expect(a.startsWith('file_document.pdf_')).toBe(true);
  });
});
