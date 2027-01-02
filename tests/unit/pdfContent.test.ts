import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parkHistory,
  parkUnless,
  provePark,
  readContent,
  versionOf,
  type ParkedContent,
} from '../../src/services/pdfContent';
import { emptyHistory, recordChange } from '../../src/state/history';

const bytes = (n: number) => new Uint8Array([n, n, n]);

beforeEach(() => vi.stubGlobal('navigator', { userAgentData: { brands: [{ brand: 'Chromium' }] } }));
afterEach(() => vi.unstubAllGlobals());

const parkedOf = async (array: Uint8Array) => {
  await provePark(array);
  return parkUnless({ pdfBytes: array }, -1).pdfBytes as ParkedContent;
};

describe('parked versions', () => {
  it('stay the same version as a blob and read back', async () => {
    const array = bytes(1);
    const parked = await parkedOf(array);
    expect(parked.blob).toBeInstanceOf(Blob);
    expect(await parkedOf(array)).toBe(parked);
    expect(versionOf(parked)).toBe(versionOf(array));
    const again = await readContent(parked);
    expect(Array.from(again)).toEqual([1, 1, 1]);
    expect(versionOf(again)).toBe(versionOf(array));
    expect(parkUnless({ pdfBytes: again }, -1).pdfBytes).toBe(parked);
  });

  it('keeps the array where the blob does not read, and where blobs are not proved', async () => {
    const array = bytes(3);
    vi.spyOn(Blob.prototype, 'slice').mockReturnValueOnce(new Blob([]));
    await provePark(array);
    expect(parkUnless({ pdfBytes: array }, -1).pdfBytes).toBe(array);
    vi.restoreAllMocks();
    vi.stubGlobal('navigator', {});
    await provePark(array);
    expect(parkUnless({ pdfBytes: array }, -1).pdfBytes).toBe(array);
  });

  it('leaves the version on the screen as an array', async () => {
    const [old, shown] = [bytes(1), bytes(2)];
    await provePark(old);
    await provePark(shown);
    const state = { pdfBytes: shown };
    expect(parkUnless(state, versionOf(shown))).toBe(state);
    expect(parkUnless({ pdfBytes: old }, versionOf(shown)).pdfBytes).not.toBeInstanceOf(Uint8Array);
  });

  it('parks a history only where something is to park', async () => {
    const [old, shown] = [bytes(1), bytes(2)];
    let history = recordChange(emptyHistory<{ pdfBytes: Uint8Array }>(), { pdfBytes: old });
    history = recordChange(history, { pdfBytes: shown });
    await provePark(old);
    const parked = parkHistory(history, versionOf(shown));
    expect(parked.past[0].pdfBytes).not.toBeInstanceOf(Uint8Array);
    expect(parked.past[1]).toBe(history.past[1]);
    expect(parkHistory(parked, versionOf(shown))).toBe(parked);
  });

  it('counts a parked version and the array read back from it once in the undo budget', async () => {
    const [first, second] = [bytes(1), bytes(2)];
    const parked = await parkedOf(second);
    const limits = { bytesOf: (s: { pdfBytes: Uint8Array | ParkedContent }) => s.pdfBytes, maxBytes: 7 };
    type State = { pdfBytes: Uint8Array | ParkedContent };
    let history = recordChange(emptyHistory<State>(), { pdfBytes: first }, limits);
    history = recordChange(history, { pdfBytes: parked }, limits);
    history = recordChange(history, { pdfBytes: await readContent(parked) }, limits);
    expect(history.past).toHaveLength(3);
  });
});
