import { describe, expect, it } from 'vitest';
import { pageNow, pagesMoved, pagesReplaced, pagesSeen } from '../../src/services/pageNumbers';
import {
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
  remapAnnotationsOnPageMove,
} from '../../src/services/pdfEngine';

const numbers = (docId: string, seen: number) => [1, 2, 3, 4].map((n) => pageNow(docId, n, seen));

describe('the page a press meant', () => {
  it('is followed through every kind of change, and is null once it is gone', () => {
    const seen = pagesSeen();
    expect(numbers('a', seen)).toEqual([1, 2, 3, 4]);
    pagesMoved('a', (e) => ({ ...e, annotations: remapAnnotationsOnPageMove(e.annotations, 2, 4) }));
    expect(numbers('a', seen)).toEqual([1, 4, 2, 3]);
    pagesMoved('a', (e) => ({ ...e, annotations: remapAnnotationsOnPageDuplicate(e.annotations, 2) }));
    expect(numbers('a', seen)).toEqual([1, 5, 2, 4]);
    pagesMoved('a', (e) => ({ ...e, annotations: remapAnnotationsOnPageInsert(e.annotations, 1) }));
    expect(numbers('a', seen)).toEqual([1, 6, 3, 5]);
    pagesMoved('a', (e) => ({ ...e, annotations: e.annotations.filter((m) => m.pageNumber !== 3) }));
    expect(numbers('a', seen)).toEqual([1, 6, null, 5]);
    // What is on the screen now has these numbers already.
    expect(numbers('a', pagesSeen())).toEqual([1, 2, 3, 4]);
  });

  it('knows nothing of a version that came back, and nothing of another document', () => {
    const seen = pagesSeen();
    pagesReplaced('b');
    expect(numbers('b', seen)).toEqual([null, null, null, null]);
    expect(numbers('a', seen)).toEqual([1, 2, 3, 4]);
  });
});
