import { describe, expect, it, vi } from 'vitest';
import type * as pdfjsLib from 'pdfjs-dist';
import { currentOutlineEntry, loadOutline, type OutlineEntry } from '../../src/services/outline';

function fakeDoc(outline: unknown, extras: Record<string, unknown> = {}): pdfjsLib.PDFDocumentProxy {
  return {
    getOutline: vi.fn().mockResolvedValue(outline),
    getDestination: vi
      .fn()
      .mockImplementation(async (name: string) => (name === 'ch2' ? [{ num: 7 }] : null)),
    getPageIndex: vi.fn().mockResolvedValue(6),
    ...extras,
  } as unknown as pdfjsLib.PDFDocumentProxy;
}

describe('loadOutline', () => {
  it('returns an empty list when there are no bookmarks', async () => {
    expect(await loadOutline(fakeDoc(null))).toEqual([]);
  });

  it('resolves named and explicit destinations into page numbers', async () => {
    const doc = fakeDoc([
      { title: 'Intro', dest: [2, { name: 'Fit' }], items: [] },
      { title: 'Chapter 2', dest: 'ch2', items: [{ title: 'Nested', dest: 'missing', items: [] }] },
    ]);
    const outline = await loadOutline(doc);
    expect(outline[0]).toMatchObject({ title: 'Intro', pageNumber: 3 });
    expect(outline[1]).toMatchObject({ title: 'Chapter 2', pageNumber: 7 });
    expect(outline[1].items[0]).toMatchObject({ title: 'Nested', pageNumber: null });
  });

  it('survives a failing outline', async () => {
    const doc = fakeDoc(null, { getOutline: vi.fn().mockRejectedValue(new Error('bad')) });
    expect(await loadOutline(doc)).toEqual([]);
  });
});

describe('currentOutlineEntry', () => {
  const tree: OutlineEntry[] = [
    { title: 'A', pageNumber: 1, items: [{ title: 'A1', pageNumber: 3, items: [] }] },
    { title: 'B', pageNumber: 8, items: [] },
  ];
  it('picks the last entry at or before the page', () => {
    expect(currentOutlineEntry(tree, 4)?.title).toBe('A1');
    expect(currentOutlineEntry(tree, 9)?.title).toBe('B');
    expect(currentOutlineEntry(tree, 1)?.title).toBe('A');
  });
});
