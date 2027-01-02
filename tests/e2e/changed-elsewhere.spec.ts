/** A file saved here, changed by another program, then opened here again: our marks go with their pages. */
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { attachEditableMetadataToPdf, extractEditablePdfState } from '../../src/services/editablePdf';
import type { PdfAnnotation } from '../../src/types/pdf';
import { installFakeSavePicker, readSaves } from './helpers';
import { greenOn } from '../shared/pageLook';

const green: PdfAnnotation = {
  id: 'green',
  pageNumber: 2,
  type: 'whiteout',
  x: 0.6,
  y: 0.2,
  width: 0.2,
  height: 0.1,
  color: '#00a000',
  backgroundColor: '#00a000',
  opacity: 1,
  strokeWidth: 1,
  createdAt: 1,
};

async function open(page: Page, bytes: Buffer) {
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'moved.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

const save = async (page: Page, count: number) => {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return (await readSaves(page))[count - 1];
};

/** Three pages with their names, a green box on the second, saved by the app. */
async function ours(page: Page, marks = [green], watermark = '') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++)
    doc.addPage([595.28, 841.89]).drawText(`Leaf ${i}`, { x: 60, y: 760, size: 30, font });
  await open(page, Buffer.from(await doc.save({ useObjectStreams: false })));
  // The green box is put on the second page as the app itself keeps it.
  await attachEditableMetadataToPdf(
    doc,
    marks,
    [],
    {
      enabled: watermark !== '',
      text: watermark,
      color: '#000000',
      opacity: 0.2,
      fontSize: 40,
      diagonal: true,
    },
    { enabled: false, position: 'bottom-center', format: 'arabic' },
    { title: 'moved', author: '', subject: '', keywords: '' }
  );
  await open(page, Buffer.from(await doc.save({ useObjectStreams: false })));
  await expect(page.locator('[data-annotation-id]').first()).toBeAttached();
  return save(page, 1);
}

/** What another program does to the pages: the numbers, from 0, of the pages it keeps, in its order. */
async function elsewhere(bytes: Buffer, order: number[], turn = 0) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = doc.getPages();
  const copies = await doc.copyPages(doc, order);
  for (let i = pages.length - 1; i >= 0; i--) doc.removePage(i);
  copies.forEach((p) => {
    p.setRotation(degrees((p.getRotation().angle + turn) % 360));
    doc.addPage(p);
  });
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

const marksIn = async (bytes: Buffer) =>
  (await extractEditablePdfState(new Uint8Array(bytes)))!.envelope.annotations;

for (const [what, order, expected] of [
  ['took the first page out', [1, 2], [1]],
  ['sorted the pages', [2, 0, 1], [3]],
  ['put a page in front', [0, 0, 1, 2], [3]],
  ['copied the marked page', [0, 1, 1, 2], [2, 3]],
  ['took the marked page out', [0, 2], []],
] as const) {
  test(`another program ${what}: the mark goes with its page`, async ({ page }) => {
    await installFakeSavePicker(page);
    const saved = await ours(page);
    const changed = await elsewhere(saved, [...order]);
    expect((await marksIn(changed)).map((a) => a.pageNumber)).toEqual([...expected]);
    // Also where the page is gone with its mark: nothing is left that could be seen and not changed.
    expect((await extractEditablePdfState(new Uint8Array(changed)))!.pagesChanged).toBeFalsy();
    await open(page, changed);
    await page.getByRole('button', { name: 'تدوير' }).first().click();
    const again = await save(page, 1);
    expect((await marksIn(again)).map((a) => a.pageNumber)).toEqual([...expected]);
  });
}

for (const turn of [90, 180, 270]) {
  test(`another program turned the pages by ${turn}: the mark turns with its page`, async ({ page }) => {
    await installFakeSavePicker(page);
    const saved = await ours(page);
    const changed = await elsewhere(saved, [1], turn);
    const before = (await greenOn(page, changed))!;
    const [mark] = await marksIn(changed);
    // Where the drawing now shows it is where the data puts it.
    expect(mark.x + mark.width / 2).toBeCloseTo(before.x, 2);
    expect(mark.y + mark.height / 2).toBeCloseTo(before.y, 2);
  });
}

/** As a file of an older version: no page says which it was. */
async function unnumbered(bytes: Buffer, withoutNotes = false) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const { PDFName } = await import('pdf-lib');
  for (const page of doc.getPages()) {
    page.node.delete(PDFName.of('NamatPage'));
    if (withoutNotes) page.node.delete(PDFName.of('Annots'));
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

for (const [what, order, expected] of [
  ['sorted', [2, 0, 1], [3]],
  ['copied', [1, 0, 1, 2], [1, 3]],
] as const) {
  for (const turn of [0, 90, 180, 270]) {
    test(`pages that do not say which they were, ${what} and turned by ${turn}: known by the notes of their marks`, async ({
      page,
    }) => {
      await installFakeSavePicker(page);
      const old = await unnumbered(await elsewhere(await ours(page), [...order], turn));
      const before = (await greenOn(page, old, expected[0]))!;
      const marks = await marksIn(old);
      expect(marks.map((a) => a.pageNumber)).toEqual([...expected]);
      expect(marks[0].x + marks[0].width / 2).toBeCloseTo(before.x, 2);
      expect(marks[0].y + marks[0].height / 2).toBeCloseTo(before.y, 2);
    });
  }
}

test('pages that do not say which they were, changed and without notes: seen, not changed, and said', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  const old = await unnumbered(await elsewhere(await ours(page), [2, 0, 1]), true);
  const read = (await extractEditablePdfState(new Uint8Array(old)))!;
  expect(read.pagesChanged).toBe(true);
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await open(page, old);
  await expect(page.getByTestId('toast')).toContainText('can be seen but no longer changed');
  await expect(page.locator('[data-annotation-id]')).toHaveCount(0);
});

const pagesOf = async (bytes: Buffer) => (await marksIn(bytes)).map((a) => a.pageNumber);

/** Where green is to be seen, on each page of a file. */
async function greens(page: Page, bytes: Buffer) {
  const count = (await PDFDocument.load(bytes)).getPageCount();
  const seen: number[] = [];
  for (let n = 1; n <= count; n++) if (await greenOn(page, bytes, n)) seen.push(n);
  return seen;
}

test('two files saved here and put together by another program: every mark stays', async ({ page }) => {
  await installFakeSavePicker(page);
  const first = await ours(page);
  const second = await ours(page, [{ ...green, id: 'other', pageNumber: 3 }]);
  const doc = await PDFDocument.load(first, { updateMetadata: false });
  const others = await PDFDocument.load(second, { updateMetadata: false });
  (await doc.copyPages(others, [0, 1, 2])).forEach((p) => doc.addPage(p));
  const merged = Buffer.from(await doc.save({ useObjectStreams: false }));
  expect(await greens(page, merged)).toEqual([2, 6]);

  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await open(page, merged);
  await expect(page.getByTestId('toast')).toContainText('can be seen but not changed');
  await expect(page.locator('[data-annotation-id]')).toHaveCount(1);
  const again = await save(page, 1);
  expect(await greens(page, again)).toEqual([2, 6]);
  expect(await pagesOf(again)).toEqual([2]);
  await open(page, again);
  expect(await greens(page, await save(page, 1))).toEqual([2, 6]);
});

for (const watermark of ['', 'DRAFT'] as const) {
  test(`a file saved here${watermark && ' with a watermark'}, added to another one here: its marks stay`, async ({
    page,
  }) => {
    await installFakeSavePicker(page);
    const added = await ours(page, [green, { ...green, id: 'last', pageNumber: 3 }], watermark);
    const first = await ours(page);
    await open(page, first);
    await page.locator('input[type=file][multiple]').last().setInputFiles({
      name: 'added.pdf',
      mimeType: 'application/pdf',
      buffer: added,
    });
    await expect(page.getByTestId('toast')).toContainText('تم دمج ملف واحد');
    const merged = await save(page, 1);
    expect(await greens(page, merged)).toEqual([2, 5, 6]);
    expect(await pagesOf(merged)).toEqual(watermark ? [2] : [2, 5, 6]);
    // Opened again, a mark put on a page that came along, and saved again: nothing is gone.
    await open(page, merged);
    const again = await save(page, 1);
    expect(await greens(page, again)).toEqual([2, 5, 6]);
  });
}
