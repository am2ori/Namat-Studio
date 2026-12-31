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

  it('does not take in the rest of the file when the answer goes on to its end, as on Android', async () => {
    let given = 0;
    let stopped = false;
    const rest = new ReadableStream<Uint8Array>({
      pull(stream) {
        given += 1024;
        if (given > 1024 * 1024) stream.close();
        else stream.enqueue(new Uint8Array(1024).fill(given / 1024));
      },
      cancel: () => void (stopped = true),
    });
    vi.stubGlobal('fetch', async () => new Response(rest, { status: 206 }));
    const part = await readPart('u', 0, 1500);
    expect(part).toHaveLength(1500);
    expect([part[0], part[1023], part[1024], part[1499]]).toEqual([1, 1, 2, 2]);
    expect(part.buffer.byteLength).toBe(1500);
    expect(stopped).toBe(true);
    expect(given).toBeLessThan(5 * 1024);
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
