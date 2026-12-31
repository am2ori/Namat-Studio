import { afterEach, describe, expect, it, vi } from 'vitest';
import { adoptCopy, readPart, releaseIfNeverUsed, releaseUnused } from '../../src/services/nativeCopy';

const answer = (status: number, length: number) =>
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(length), { status }));
afterEach(() => vi.unstubAllGlobals());

const copy = () => ({ url: 'u', byteLength: 4, sha256: 'x', release: vi.fn(async () => {}) });

describe('reading a part', () => {
  it('cuts an answer that holds more than was asked for', async () => {
    answer(206, 100);
    expect(await readPart('u', 10, 20)).toHaveLength(10);
  });

  it('takes a whole file, a short answer and a refusal for faults', async () => {
    answer(200, 100);
    await expect(readPart('u', 10, 20)).rejects.toThrow('200');
    answer(206, 3);
    await expect(readPart('u', 10, 20)).rejects.toThrow('short');
    answer(404, 0);
    await expect(readPart('u', 10, 20)).rejects.toThrow('404');
  });
});

describe('letting go of copies', () => {
  it('releases what had a document and has none, once', () => {
    const [shown, closed, never] = [copy(), copy(), copy()];
    adoptCopy(shown);
    adoptCopy(closed);
    releaseUnused(new Set([shown]));
    releaseUnused(new Set([shown]));
    expect(shown.release).not.toHaveBeenCalled();
    expect(closed.release).toHaveBeenCalledTimes(1);
    releaseIfNeverUsed(never);
    releaseIfNeverUsed(shown);
    expect(never.release).toHaveBeenCalledTimes(1);
    expect(shown.release).not.toHaveBeenCalled();
    releaseUnused(new Set());
  });
});
