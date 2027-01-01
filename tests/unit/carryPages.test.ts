import { readFileSync } from 'node:fs';
import * as lib from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { carryPages } from '../../src/services/carryPages';
import * as parts from '../shared/pdfParts';

const theirs = (which: 'a' | 'b') => readFileSync(`tests/shared/theirs-${which}.pdf`);

async function merged(first: Uint8Array, second: Uint8Array) {
  const dest = await parts.load(first);
  const src = await parts.load(second);
  const result = carryPages(lib, dest, src, src.getPageIndices(), { attachments: true });
  const bytes = await dest.save();
  return { bytes, result, doc: await parts.load(bytes) };
}

async function extracted(from: Uint8Array, pages: number[]) {
  const dest = await lib.PDFDocument.create();
  carryPages(
    lib,
    dest,
    await parts.load(from),
    pages.map((n) => n - 1),
    { attachments: false }
  );
  return parts.load(await dest.save());
}

describe('a file added to another', () => {
  it('brings layers, links, bookmarks, labels, attachments and its form along', async () => {
    const [a, b] = [theirs('a'), theirs('b')];
    const { doc, bytes } = await merged(a, b);
    expect(doc.getPageCount()).toBe(6);
    expect(parts.layers(doc)).toEqual([
      ['A layer', true],
      ['B layer', true],
    ]);
    const own = await parts.load(a);
    const other = await parts.load(b);
    // Each bookmark and link leads where it led, three pages further on.
    expect(parts.bookmarks(doc).slice(3)).toEqual(
      parts.bookmarks(other).map(([title, page]) => [title, (page as number) + 3])
    );
    expect(parts.bookmarks(doc).slice(0, 3)).toEqual(parts.bookmarks(own));
    for (const page of [1, 2, 3]) {
      const before = parts.links(other, page);
      expect(parts.links(doc, page + 3)).toHaveLength(before.length);
      for (const [i, target] of parts.links(doc, page + 3).entries()) {
        // By name before or not: now written out, and on a page of the added file.
        if (typeof before[i] === 'number') expect(target).toBe((before[i] as number) + 3);
        else if (before[i] !== undefined) expect(target).toBeGreaterThan(3);
      }
    }
    expect(parts.attachments(doc)).toEqual(['A.txt', 'B.txt']);
    expect(parts.labels(doc)).toEqual(['0:/r', '2:A-/D@5', '3:/r@1', '5:A-/D@5']);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA', 'qtyB', 'totalB']);
    expect(parts.form(doc).order).toEqual(['totalA', 'totalB']);
    expect(bytes.length).toBeLessThan(a.length + b.length);
  });

  it('gives a field whose name is taken a new one, in the sums too', async () => {
    const a = theirs('a');
    const { doc, result } = await merged(a, a);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA', 'qtyA_2', 'totalA_2']);
    expect(Object.fromEntries(result.renamed)).toEqual({ qtyA: 'qtyA_2', totalA: 'totalA_2' });
    expect(parts.form(doc).scripts).toContain('getField("qtyA_2")');
    expect(parts.form(doc).scripts).toContain('getField("qtyA")');
    expect(parts.attachments(doc)).toEqual(['A (2).txt', 'A.txt']);
    expect(parts.layers(doc)).toHaveLength(2);
  });
});

describe('extracted pages', () => {
  it('keep their layers, links, bookmarks, labels and fields', async () => {
    const doc = await extracted(theirs('a'), [1, 2, 3]);
    const own = await parts.load(theirs('a'));
    expect(parts.layers(doc)).toEqual([['A layer', true]]);
    expect(parts.bookmarks(doc)).toEqual(parts.bookmarks(own));
    expect(parts.links(doc, 1).every((target) => typeof target !== 'string')).toBe(true);
    expect(parts.labels(doc)).toEqual(['0:/r@1', '2:A-/D@5']);
    expect(parts.form(doc).fields).toEqual(['qtyA', 'totalA']);
    expect(parts.form(doc).order).toEqual(['totalA']);
  });

  it('carry nothing of the pages that stay behind', async () => {
    const doc = await extracted(theirs('a'), [3]);
    const all = parts.everything(doc);
    expect(all).toContain('A page 3');
    // The form and its sum are on page 2, the hidden line and its layer on page 1.
    const left = [
      'A page 1',
      'HIDDEN A',
      'A layer',
      'A page 2',
      'A chapter 1',
      'A chapter 2',
      'qtyA',
      'totalA',
    ];
    for (const words of left) expect(all).not.toContain(words);
    expect(parts.bookmarks(doc)).toEqual([['A chapter 3', 1]]);
    expect(parts.attachments(doc)).toEqual([]);
    expect(parts.labels(doc)).toEqual(['0:A-/D@5']);
  });

  it('take the order that was asked for, and a page twice', async () => {
    const doc = await extracted(theirs('a'), [3, 1, 3]);
    expect(doc.getPageCount()).toBe(3);
    expect(parts.bookmarks(doc)).toEqual([
      ['A chapter 1', 2],
      ['A chapter 3', 1],
    ]);
  });
});
