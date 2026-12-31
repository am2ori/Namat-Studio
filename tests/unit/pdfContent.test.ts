import { describe, expect, it } from 'vitest';
import { park, parkHistory, parkUnless, readContent, versionOf } from '../../src/services/pdfContent';
import { emptyHistory, recordChange } from '../../src/state/history';

const bytes = (n: number) => new Uint8Array([n, n, n]);

describe('parked versions', () => {
  it('stay the same version as a blob and read back', async () => {
    const array = bytes(1);
    const parked = park(array);
    expect(parked).toBe(park(array));
    expect(versionOf(parked)).toBe(versionOf(array));
    const again = await readContent(parked);
    expect(Array.from(again)).toEqual([1, 1, 1]);
    expect(versionOf(again)).toBe(versionOf(array));
    expect(park(again)).toBe(parked);
  });

  it('leaves the version on the screen as an array', () => {
    const [old, shown] = [bytes(1), bytes(2)];
    const state = { pdfBytes: shown };
    expect(parkUnless(state, versionOf(shown))).toBe(state);
    expect(parkUnless({ pdfBytes: old }, versionOf(shown)).pdfBytes).not.toBeInstanceOf(Uint8Array);
  });

  it('parks a history only where something is to park', () => {
    const [old, shown] = [bytes(1), bytes(2)];
    let history = recordChange(emptyHistory<{ pdfBytes: Uint8Array }>(), { pdfBytes: old });
    history = recordChange(history, { pdfBytes: shown });
    const parked = parkHistory(history, versionOf(shown));
    expect(parked.past[0].pdfBytes).not.toBeInstanceOf(Uint8Array);
    expect(parked.past[1]).toBe(history.past[1]);
    expect(parkHistory(parked, versionOf(shown))).toBe(parked);
  });
});
