import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  findSearchMatches,
  remapAnnotationsOnPageDuplicate,
  remapAnnotationsOnPageInsert,
  remapAnnotationsOnPageMove,
  remapAnnotationsOnPagesExtract,
  rotateAnnotationsForPage,
  rotateFormFieldsForPage,
} from '../../src/services/pdfEngine';
import {
  deletePageBytes,
  duplicatePageBytes,
  exportFlattenedPdfBytes,
  extractPagesBytes,
  insertBlankPageBytes,
  mergePdfFilesBytes,
  movePageBytes,
  rotateAllPagesBytes,
  rotatePageBytes,
  verifyPdfOutput,
} from '../../src/services/pdfWriter';
import { InvalidPdfOutputError } from '../../src/services/pdfOutputError';
import { normalizeArabicText } from '../../src/services/searchText';
import type { PdfAnnotation, PdfFormField } from '../../src/types/pdf';

/** Page N gets width 100*N so pages stay identifiable after reordering. */
async function makePdf(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pageCount; i++) doc.addPage([100 * i, 200]);
  return doc.save();
}

async function widths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => p.getWidth());
}

function ann(id: string, pageNumber: number, extra: Partial<PdfAnnotation> = {}): PdfAnnotation {
  return {
    id,
    pageNumber,
    type: 'rect',
    x: 0.1,
    y: 0.2,
    width: 0.3,
    height: 0.1,
    color: '#000000',
    opacity: 1,
    strokeWidth: 2,
    fontSize: 14,
    createdAt: 0,
    ...extra,
  };
}

describe('page operations', () => {
  it('deletes the chosen page and refuses to delete the only page', async () => {
    expect(await widths(await deletePageBytes(await makePdf(3), 2))).toEqual([100, 300]);
    await expect(deletePageBytes(await makePdf(1), 1)).rejects.toThrow();
  });

  it('duplicates a page right after the original', async () => {
    expect(await widths(await duplicatePageBytes(await makePdf(3), 2))).toEqual([100, 200, 200, 300]);
  });

  it('moves a page forward and backward', async () => {
    const base = await makePdf(4);
    expect(await widths(await movePageBytes(base, 1, 3))).toEqual([200, 300, 100, 400]);
    expect(await widths(await movePageBytes(base, 4, 2))).toEqual([100, 400, 200, 300]);
  });

  it('leaves the document untouched for an invalid or no-op move', async () => {
    const base = await makePdf(3);
    expect(await movePageBytes(base, 2, 2)).toBe(base);
    expect(await movePageBytes(base, 0, 2)).toBe(base);
    expect(await movePageBytes(base, 1, 9)).toBe(base);
  });

  it('inserts a blank page of the same size after the given page', async () => {
    expect(await widths(await insertBlankPageBytes(await makePdf(3), 1))).toEqual([100, 100, 200, 300]);
  });

  it('merges extra files after the base document', async () => {
    const { bytes: merged } = await mergePdfFilesBytes(await makePdf(2), [
      await makePdf(1),
      await makePdf(3),
    ]);
    expect(await widths(merged)).toEqual([100, 200, 100, 100, 200, 300]);
  });

  it('extracts the requested pages in the requested order and ignores out-of-range numbers', async () => {
    expect(await widths(await extractPagesBytes(await makePdf(4), [3, 1, 99]))).toEqual([300, 100]);
    await expect(extractPagesBytes(await makePdf(2), [7])).rejects.toThrow();
  });

  it('rotates one page or all pages and wraps around 360 degrees', async () => {
    const base = await makePdf(2);
    const one = await PDFDocument.load(await rotatePageBytes(base, 2, 90));
    expect(one.getPages().map((p) => p.getRotation().angle)).toEqual([0, 90]);
    const all = await PDFDocument.load(await rotateAllPagesBytes(await rotateAllPagesBytes(base, -90), -90));
    expect(all.getPages().map((p) => p.getRotation().angle)).toEqual([180, 180]);
    const full = await PDFDocument.load(await rotatePageBytes(await rotatePageBytes(base, 1, -90), 1, 90));
    expect(full.getPage(0).getRotation().angle).toBe(0);
  });
});

describe('annotation bookkeeping when pages change', () => {
  it('rotating clockwise then counter-clockwise restores rectangles and ink points', () => {
    const original = [
      ann('a', 1, { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }),
      ann('pen', 1, {
        type: 'pen',
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.6, y: 0.4 },
        ],
      }),
      ann('other-page', 2),
    ];
    const back = rotateAnnotationsForPage(rotateAnnotationsForPage(original, 1, 90), 1, -90);
    for (let i = 0; i < original.length; i++) {
      expect(back[i].x).toBeCloseTo(original[i].x);
      expect(back[i].y).toBeCloseTo(original[i].y);
      expect(back[i].width).toBeCloseTo(original[i].width);
      expect(back[i].height).toBeCloseTo(original[i].height);
    }
    expect(back[1].points?.[1].x).toBeCloseTo(0.6);
    expect(back[1].points?.[1].y).toBeCloseTo(0.4);
    expect(back[2]).toBe(original[2]); // untouched pages keep the same object
  });

  it('rotates an arrow with its end points, so it keeps pointing the same way on the page', () => {
    const arrow = ann('arrow', 1, {
      type: 'arrow',
      x: 0.1,
      y: 0.2,
      width: 0.4,
      height: 0.3,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.5, y: 0.5 },
      ],
    });
    const [rotated] = rotateAnnotationsForPage([arrow], 1, 90);
    // (x, y) -> (1 - y, x)
    expect(rotated.points?.[0].x).toBeCloseTo(0.8);
    expect(rotated.points?.[0].y).toBeCloseTo(0.1);
    expect(rotated.points?.[1].x).toBeCloseTo(0.5);
    expect(rotated.points?.[1].y).toBeCloseTo(0.5);
    const back = rotateAnnotationsForPage([rotated], 1, -90)[0];
    expect(back.points?.[0].x).toBeCloseTo(0.1);
    expect(back.points?.[1].y).toBeCloseTo(0.5);
  });

  it('gives an arrow saved by an older version (no points) its two ends before rotating', () => {
    const legacy = ann('old-arrow', 1, { type: 'arrow', x: 0.2, y: 0.4, width: 0.4, height: 0.1 });
    expect(legacy.points).toBeUndefined();
    const [rotated] = rotateAnnotationsForPage([legacy], 1, 90);
    // it used to run left to right at y = 0.45; after a 90° turn it must run top to bottom at x = 0.55
    expect(rotated.points).toHaveLength(2);
    expect(rotated.points![0].x).toBeCloseTo(0.55);
    expect(rotated.points![1].x).toBeCloseTo(0.55);
    expect(rotated.points![0].y).toBeCloseTo(0.2);
    expect(rotated.points![1].y).toBeCloseTo(0.6);
  });

  it('rotating swaps width and height and keeps the box inside the page', () => {
    const [rotated] = rotateAnnotationsForPage(
      [ann('a', 1, { x: 0.7, y: 0.85, width: 0.3, height: 0.15 })],
      1,
      90
    );
    expect(rotated.width).toBeCloseTo(0.15);
    expect(rotated.height).toBeCloseTo(0.3);
    expect(rotated.x).toBeGreaterThanOrEqual(0);
    expect(rotated.x + rotated.width).toBeLessThanOrEqual(1.0000001);
    expect(rotated.y + rotated.height).toBeLessThanOrEqual(1.0000001);
  });

  it('rotates form fields the same way', () => {
    const field = {
      id: 'f',
      fieldName: 'f',
      pageNumber: 1,
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.1,
    } as PdfFormField;
    const [back] = rotateFormFieldsForPage(rotateFormFieldsForPage([field], 1, 90), 1, -90);
    expect(back.x).toBeCloseTo(0.1);
    expect(back.y).toBeCloseTo(0.2);
    expect(back.width).toBeCloseTo(0.3);
  });

  it('follows a moved page', () => {
    const items = [1, 2, 3, 4].map((n) => ({ id: `p${n}`, pageNumber: n }));
    const pages = (moved: { pageNumber: number }[]) => moved.map((m) => m.pageNumber);
    expect(pages(remapAnnotationsOnPageMove(items, 1, 3))).toEqual([3, 1, 2, 4]);
    expect(pages(remapAnnotationsOnPageMove(items, 4, 2))).toEqual([1, 3, 4, 2]);
  });

  it('copies annotations onto a duplicated page and shifts later ones', () => {
    const items = [ann('a', 1), ann('b', 2), ann('c', 3)];
    const result = remapAnnotationsOnPageDuplicate(items, 2);
    const byPage = (n: number) => result.filter((r) => r.pageNumber === n).length;
    expect([byPage(1), byPage(2), byPage(3), byPage(4)]).toEqual([1, 1, 1, 1]);
    expect(new Set(result.map((r) => r.id)).size).toBe(result.length); // clones get fresh ids
  });

  it('renumbers what sits on extracted pages and drops the rest', () => {
    const items = [ann('a', 2), ann('b', 5), ann('c', 5), ann('d', 9)];
    const out = remapAnnotationsOnPagesExtract(items, [5, 2]);
    expect(out.map((x) => [x.id, x.pageNumber])).toEqual([
      ['b', 1],
      ['c', 1],
      ['a', 2],
    ]);
  });

  it('gives a page extracted twice its items twice, with distinct ids', () => {
    const out = remapAnnotationsOnPagesExtract([ann('a', 3)], [3, 3]);
    expect(out.map((x) => [x.id, x.pageNumber])).toEqual([
      ['a', 1],
      ['a_1', 2],
    ]);
  });

  it('shifts annotations after an inserted blank page', () => {
    const result = remapAnnotationsOnPageInsert([ann('a', 1), ann('b', 2), ann('c', 3)], 1);
    expect(result.map((r) => r.pageNumber)).toEqual([1, 3, 4]);
  });
});

// Annotations, watermarks and page numbers are drawn on a <canvas>, so exporting *with* them is covered
// by the browser tests in tests/e2e (save-repeat.spec.ts). Here: everything that needs no canvas.
describe('exporting the final PDF', () => {
  const noWatermark = { enabled: false, text: '', color: '#000', opacity: 0.2, fontSize: 40, diagonal: true };
  const noNumbers = { enabled: false, position: 'bottom-center', format: 'numeric' } as const;
  const emptyMeta = { title: '', author: '', subject: '', keywords: '' };

  it('keeps every page and writes the metadata', async () => {
    const out = await exportFlattenedPdfBytes(await makePdf(3), [], [], noWatermark, noNumbers, {
      title: 'عقد',
      author: 'Umar',
      subject: '',
      keywords: 'a, b',
    });
    const doc = await PDFDocument.load(out);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toBe('عقد');
    expect(doc.getAuthor()).toBe('Umar');
    expect(doc.getKeywords()).toBe('a, b');
  });

  it('is repeatable: exporting the same original with the same state gives the same pages', async () => {
    const base = await makePdf(2);
    const a = await exportFlattenedPdfBytes(base, [], [], noWatermark, noNumbers, emptyMeta);
    const b = await exportFlattenedPdfBytes(base, [], [], noWatermark, noNumbers, emptyMeta);
    expect(await widths(a)).toEqual(await widths(b));
    expect(Math.abs(a.length - b.length)).toBeLessThan(64);
  });

  it('does not modify the original bytes', async () => {
    const base = await makePdf(2);
    const copy = base.slice();
    await exportFlattenedPdfBytes(base, [], [], noWatermark, noNumbers, emptyMeta);
    expect(base).toEqual(copy);
  });
});

describe('verifyPdfOutput (checked before anything is written)', () => {
  const noWatermark = { enabled: false, text: '', color: '#000', opacity: 0.2, fontSize: 40, diagonal: true };
  const noNumbers = { enabled: false, position: 'bottom-center', format: 'numeric' } as const;
  const emptyMeta = { title: '', author: '', subject: '', keywords: '' };

  it('accepts a real export with the expected number of pages', async () => {
    const out = await exportFlattenedPdfBytes(await makePdf(3), [], [], noWatermark, noNumbers, emptyMeta);
    await expect(verifyPdfOutput(out, 3)).resolves.toBeUndefined();
    await expect(verifyPdfOutput(out)).resolves.toBeUndefined();
  });

  it('rejects empty output and files that are not PDFs', async () => {
    await expect(verifyPdfOutput(new Uint8Array(0))).rejects.toBeInstanceOf(InvalidPdfOutputError);
    const text = new TextEncoder().encode('this is not a pdf, it is just some text of reasonable length');
    await expect(verifyPdfOutput(text)).rejects.toThrow(/header/);
  });

  it('rejects a truncated PDF (cut off before the end-of-file marker)', async () => {
    const good = await makePdf(2);
    await expect(verifyPdfOutput(good.slice(0, good.length - 40))).rejects.toThrow(/truncated/);
  });

  it('rejects a PDF whose structure is broken even though header and trailer look fine', async () => {
    const good = new TextDecoder('latin1').decode(await makePdf(2));
    const broken = good.replace(/\/Type\s*\/Catalog/, '/Type /Nothing').replace(/\/Pages/g, '/Pagez');
    const bytes = Uint8Array.from(broken, (c) => c.charCodeAt(0));
    await expect(verifyPdfOutput(bytes)).rejects.toBeInstanceOf(InvalidPdfOutputError);
  });

  it('rejects a PDF whose page count is not the expected one', async () => {
    const out = await makePdf(2);
    await expect(verifyPdfOutput(out, 3)).rejects.toThrow(/2 pages but 3/);
  });
});

describe('Arabic search normalisation', () => {
  it('treats alef forms, taa marbuta, alef maqsura, diacritics and tatweel as equal', () => {
    expect(normalizeArabicText('أَحْمَد')).toBe(normalizeArabicText('احمد'));
    expect(normalizeArabicText('مدرسة')).toBe(normalizeArabicText('مدرسه'));
    expect(normalizeArabicText('على')).toBe(normalizeArabicText('علي'));
    expect(normalizeArabicText('مـــداد')).toBe('مداد');
    expect(normalizeArabicText('')).toBe('');
  });
});

describe('findSearchMatches', () => {
  const pages = new Map<number, string>([
    [1, 'Hello World'],
    [2, 'مرحبا بكم في المستند'],
    [3, 'nothing here'],
    [4, 'say hello again'],
  ]);

  it('returns matching pages in page order, case-insensitively', () => {
    expect(findSearchMatches('HELLO', pages).map((m) => m.pageNumber)).toEqual([1, 4]);
  });

  it('ignores blank queries', () => {
    expect(findSearchMatches('   ', pages)).toEqual([]);
  });

  it('finds Arabic text and builds a snippet around the match', () => {
    const [match] = findSearchMatches('المستند', pages);
    expect(match.pageNumber).toBe(2);
    expect(match.snippet).toContain('المستند');
  });

  it('matches visual-order (reversed) Arabic text too', () => {
    const reversed = new Map([[1, [...'المستند'].reverse().join('')]]);
    expect(findSearchMatches('المستند', reversed).map((m) => m.pageNumber)).toEqual([1]);
  });

  it('returns nothing when the index is still empty', () => {
    expect(findSearchMatches('hello', new Map())).toEqual([]);
  });

  it('returns every occurrence on the same page with sequential occurrenceIndexInPage', () => {
    const multi = new Map([[1, 'alpha one alpha two alpha three']]);
    const hits = findSearchMatches('alpha', multi);
    expect(hits).toHaveLength(3);
    expect(hits.map((h) => h.occurrenceIndexInPage)).toEqual([0, 1, 2]);
  });
});

describe('page operations on password-protected PDFs', () => {
  it('rotates, inserts blank page, and deletes page on an encrypted PDF when password is provided', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const encBytes = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'tests/fixtures/password-protected.pdf'))
    );

    const rotated = await rotatePageBytes(encBytes, 1, 90, 'namat123');
    const rotatedDoc = await PDFDocument.load(rotated);
    expect(rotatedDoc.isEncrypted).toBe(false);
    expect(rotatedDoc.getPage(0).getRotation().angle).toBe(90);

    const withBlank = await insertBlankPageBytes(encBytes, 2, 'namat123');
    const blankDoc = await PDFDocument.load(withBlank);
    expect(blankDoc.isEncrypted).toBe(false);
    expect(blankDoc.getPageCount()).toBe(3);

    const deleted = await deletePageBytes(encBytes, 2, 'namat123');
    const deletedDoc = await PDFDocument.load(deleted);
    expect(deletedDoc.isEncrypted).toBe(false);
    expect(deletedDoc.getPageCount()).toBe(1);
  });
});
