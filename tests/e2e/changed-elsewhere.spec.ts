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
async function ours(page: Page) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++)
    doc.addPage([595.28, 841.89]).drawText(`Leaf ${i}`, { x: 60, y: 760, size: 30, font });
  await open(page, Buffer.from(await doc.save({ useObjectStreams: false })));
  // The green box is put on the second page as the app itself keeps it.
  await attachEditableMetadataToPdf(
    doc,
    [green],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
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

test('a file that does not number its pages, with pages changed: seen, not changed, and said', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  const saved = await ours(page);
  const doc = await PDFDocument.load(await elsewhere(saved, [2, 0, 1]), { updateMetadata: false });
  // As a file of an older version: no page says which it was.
  const { PDFName } = await import('pdf-lib');
  doc.getPages().forEach((p) => p.node.delete(PDFName.of('NamatPage')));
  const old = Buffer.from(await doc.save({ useObjectStreams: false }));
  const read = (await extractEditablePdfState(new Uint8Array(old)))!;
  expect(read.pagesChanged).toBe(true);
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await open(page, old);
  await expect(page.getByTestId('toast')).toContainText('can be seen but no longer changed');
  await expect(page.locator('[data-annotation-id]')).toHaveCount(0);
});
