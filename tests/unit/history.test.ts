import { describe, expect, it } from 'vitest';
import {
  canRedo,
  canUndo,
  emptyHistory,
  recordChange,
  redoHistory,
  undoHistory,
  type History,
} from '../../src/state/history';

type Snap = { n: number; bytes?: Uint8Array };

describe('history', () => {
  it('undoes and redoes through the states in order', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1); // 1 -> 2
    h = recordChange(h, 2); // 2 -> 3
    expect(canUndo(h)).toBe(true);
    expect(canRedo(h)).toBe(false);

    const u1 = undoHistory(h, 3)!;
    expect(u1.state).toBe(2);
    const u2 = undoHistory(u1.history, u1.state)!;
    expect(u2.state).toBe(1);
    expect(undoHistory(u2.history, u2.state)).toBeNull();

    const r1 = redoHistory(u2.history, u2.state)!;
    expect(r1.state).toBe(2);
    const r2 = redoHistory(r1.history, r1.state)!;
    expect(r2.state).toBe(3);
    expect(redoHistory(r2.history, r2.state)).toBeNull();
  });

  it('a new change after an undo drops the redo branch', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1);
    h = recordChange(h, 2);
    const u = undoHistory(h, 3)!;
    expect(canRedo(u.history)).toBe(true);
    const next = recordChange(u.history, u.state);
    expect(canRedo(next)).toBe(false);
  });

  it('merges rapid changes with the same key into one step (typing, dragging)', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1, { key: 'ann:a', now: 1000 });
    h = recordChange(h, 2, { key: 'ann:a', now: 1100 });
    h = recordChange(h, 3, { key: 'ann:a', now: 1200 });
    expect(h.past).toEqual([1]); // one entry: the state before the whole burst
    expect(undoHistory(h, 4)!.state).toBe(1);
  });

  it('keeps a burst going while it continues, and starts a new step after a pause', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1, { key: 'k', now: 0 });
    h = recordChange(h, 2, { key: 'k', now: 800 });
    h = recordChange(h, 3, { key: 'k', now: 1600 }); // 800ms after the previous one: still one burst
    expect(h.past).toEqual([1]);
    h = recordChange(h, 4, { key: 'k', now: 5000 }); // long pause: a new step
    expect(h.past).toEqual([1, 4]);
  });

  it('does not merge changes with different keys or without a key', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1, { key: 'a', now: 0 });
    h = recordChange(h, 2, { key: 'b', now: 10 });
    h = recordChange(h, 3, { now: 20 });
    h = recordChange(h, 4, { now: 30 });
    expect(h.past).toEqual([1, 2, 3, 4]);
  });

  it('an undo ends the current burst', () => {
    let h: History<number> = emptyHistory();
    h = recordChange(h, 1, { key: 'k', now: 0 });
    const u = undoHistory(h, 2)!;
    const again = recordChange(u.history, u.state, { key: 'k', now: 10 });
    expect(again.past).toEqual([1]);
  });

  it('keeps only the newest entries when the limit is exceeded', () => {
    let h: History<number> = emptyHistory();
    for (let i = 0; i < 10; i++) h = recordChange(h, i, { maxEntries: 4 });
    expect(h.past).toEqual([6, 7, 8, 9]);
  });

  it('drops the oldest entries when old PDF bytes use more than the byte budget', () => {
    const bytesOf = (s: Snap) => s.bytes ?? null;
    let h: History<Snap> = emptyHistory();
    for (let i = 0; i < 5; i++) {
      h = recordChange(h, { n: i, bytes: new Uint8Array(100) }, { maxBytes: 250, bytesOf });
    }
    // The newest is still the document on the screen when it is recorded: it takes no memory of its own.
    expect(h.past.map((s) => s.n)).toEqual([2, 3, 4]);
  });

  it('keeps undo for a document that is larger than the byte budget', () => {
    const bytesOf = (s: Snap) => s.bytes ?? null;
    const opened = new Uint8Array(300);
    let h: History<Snap> = emptyHistory();
    for (let i = 0; i < 3; i++) h = recordChange(h, { n: i, bytes: opened }, { maxBytes: 200, bytesOf });
    expect(h.past).toHaveLength(3); // three edits on a page

    // A page is deleted: the step back needs the bytes of before.
    h = recordChange(h, { n: 3, bytes: opened }, { maxBytes: 200, bytesOf });
    const back = undoHistory(h, { n: 4, bytes: new Uint8Array(290) });
    expect(back?.state.bytes).toBe(opened);
  });

  it('counts a shared byte array only once', () => {
    const bytesOf = (s: Snap) => s.bytes ?? null;
    const shared = new Uint8Array(100);
    let h: History<Snap> = emptyHistory();
    for (let i = 0; i < 6; i++) {
      h = recordChange(h, { n: i, bytes: shared }, { maxBytes: 150, bytesOf });
    }
    expect(h.past).toHaveLength(6); // annotation-only edits share the same PDF: nothing is dropped
  });

  it('does not change the history it was given', () => {
    const h0: History<number> = emptyHistory();
    const h1 = recordChange(h0, 1);
    expect(h0.past).toEqual([]);
    undoHistory(h1, 2);
    expect(h1.past).toEqual([1]);
  });
});
