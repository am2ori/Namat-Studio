import { describe, expect, it } from 'vitest';
import { HISTORY_LIMIT, canRedo, canUndo, commitChange, redo, undo, type HistoryState } from '../../src/services/history';
import type { PdfAnnotation } from '../../src/types/pdf';

const ann = (id: string) => ({ id }) as unknown as PdfAnnotation;
const start: HistoryState = { annotations: [], undoStack: [], redoStack: [] };
const ids = (list: PdfAnnotation[]) => list.map((a) => a.id);

describe('history', () => {
  it('a change can be undone, and redone', () => {
    const one = commitChange(start, [ann('a')]);
    expect(ids(one.annotations)).toEqual(['a']);
    expect(canUndo(one)).toBe(true);
    expect(canRedo(one)).toBe(false);

    const back = undo(one);
    expect(back.annotations).toEqual([]);
    expect(canUndo(back)).toBe(false);
    expect(canRedo(back)).toBe(true);

    const forward = redo(back);
    expect(ids(forward.annotations)).toEqual(['a']);
    expect(canRedo(forward)).toBe(false);
  });

  it('goes back through several steps in order', () => {
    let s = commitChange(start, [ann('a')]);
    s = commitChange(s, [ann('a'), ann('b')]);
    s = commitChange(s, [ann('a'), ann('b'), ann('c')]);
    expect(ids(undo(s).annotations)).toEqual(['a', 'b']);
    expect(ids(undo(undo(s)).annotations)).toEqual(['a']);
    expect(ids(undo(undo(undo(s))).annotations)).toEqual([]);
    expect(ids(redo(undo(undo(s))).annotations)).toEqual(['a', 'b']);
  });

  it('a new change after an undo ends the chain of redo', () => {
    let s = commitChange(start, [ann('a')]);
    s = undo(s);
    expect(canRedo(s)).toBe(true);
    s = commitChange(s, [ann('z')]);
    expect(canRedo(s)).toBe(false);
    expect(ids(s.annotations)).toEqual(['z']);
  });

  it('with nothing to undo or redo the state is returned untouched', () => {
    expect(undo(start)).toBe(start);
    expect(redo(start)).toBe(start);
  });

  it('keeps only the last steps, dropping the oldest', () => {
    let s = start;
    for (let i = 1; i <= HISTORY_LIMIT + 10; i++) s = commitChange(s, [ann(`n${i}`)]);
    expect(s.undoStack).toHaveLength(HISTORY_LIMIT);
    // the oldest kept step is the one HISTORY_LIMIT changes ago
    expect(ids(s.undoStack[0])).toEqual([`n${10}`]);
    // undoing all the way stops at the oldest kept step, it never throws
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) s = undo(s);
    expect(ids(s.annotations)).toEqual([`n${10}`]);
    expect(canUndo(s)).toBe(false);
  });
});
