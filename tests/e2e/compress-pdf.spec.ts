import { test, expect } from '@playwright/test';
import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

/** Bytes that do not compress, so the picture weighs as much in the file as in memory. */
function noise(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let seed = 987654321;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out[i] = seed >>> 24;
  }
  return out;
}

/** Two pages: the first carries one large, hard-to-compress RGB picture, the second only text. */
async function pdfWithBigPicture(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  page.drawText('Compression test', { x: 20, y: 270, size: 16 });
  const stream = doc.context.flateStream(noise(1000 * 1000 * 3), {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 1000,
    Height: 1000,
    ColorSpace: 'DeviceRGB',
    BitsPerComponent: 8,
  } as Record<string, never>);
  doc.addPage([400, 300]).drawText('Second page', { x: 20, y: 270, size: 16 });
  page.node.setXObject(PDFName.of('Im1'), doc.context.register(stream));
  page.pushOperators(
    pushGraphicsState(),
    concatTransformationMatrix(240, 0, 0, 240, 20, 20),
    drawObject('Im1'),
    popGraphicsState()
  );
  return Buffer.from(await doc.save());
}

async function imageFilters(bytes: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const filters: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFRawStream && object.dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image')) {
      filters.push(String(object.dict.lookup(PDFName.of('Filter'))));
    }
  }
  return filters;
}

async function openToolsCard(page: import('@playwright/test').Page) {
  await page
    .getByRole('button', { name: /أدوات وحفظ|Tools/ })
    .first()
    .click();
  const card = page.getByTestId('document-tools-card');
  await expect(card).toBeVisible();
  return card;
}

test.describe('Compress PDF', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await installFakeSavePicker(page);
  });

  test('shrinks a heavy picture to JPEG and keeps the pages', async ({ page }) => {
    const original = await pdfWithBigPicture();
    expect(original.length).toBeGreaterThan(2_500_000);
    expect(await imageFilters(original)).toEqual(['/FlateDecode']);
    await openPdf(page, original, 'heavy.pdf', 2);

    const card = await openToolsCard(page);
    await card.getByText('متوازن').click();
    await card.getByRole('button', { name: 'ضغط وحفظ' }).click();

    await expect.poll(async () => (await readSaves(page)).length, { timeout: 30_000 }).toBe(1);
    const [saved] = await readSaves(page);
    expect(saved.length).toBeLessThan(original.length * 0.5);
    expect(await imageFilters(saved)).toEqual(['/DCTDecode']);
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(2);

    const status = card.getByTestId('compress-status');
    await expect(status).toContainText('أخف بنسبة');
  });

  test('says so when there is nothing heavy to shrink, and writes no file', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(2), 'light.pdf', 2);
    const card = await openToolsCard(page);
    await card.getByRole('button', { name: 'ضغط وحفظ' }).click();
    await expect(card.getByTestId('compress-status')).toContainText('الملف خفيف أصلاً');
    expect(await readSaves(page)).toHaveLength(0);
  });
});
