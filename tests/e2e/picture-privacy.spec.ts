/**
 * A picture that is put on a page must not carry along what the camera wrote into it (where and when it was taken): the
 * saved PDF holds the picture, and everyone who gets the PDF can take it out.
 */
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { attachEditableMetadataToPdf, extractEditablePdfState } from '../../src/services/editablePdf';
import { SECRET, withGps } from '../gpsPicture';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

/** A photo of 40 x 20 pixels, lying on its side, with a position in it. */
async function photo(page: Page): Promise<Buffer> {
  const plain = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#c33';
    ctx.fillRect(0, 0, 40, 20);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  return withGps(Buffer.from(plain, 'base64'));
}

const dataUrlOf = (jpeg: Buffer) => `data:image/jpeg;base64,${jpeg.toString('base64')}`;
const bytesOf = (dataUrl: string) => Buffer.from(dataUrl.split(',')[1], 'base64');
const sizeOf = (page: Page, dataUrl: string) =>
  page.evaluate(async (url) => {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    return [picture.naturalWidth, picture.naturalHeight];
  }, dataUrl);

/** The pictures that the saved file holds, after checking that nothing of the camera's is anywhere in it. */
async function savedPictures(page: Page): Promise<string[]> {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBeGreaterThan(0);
  const saved = (await readSaves(page)).at(-1)!;
  const state = (await extractEditablePdfState(new Uint8Array(saved)))!;
  const pictures = state.envelope.annotations.flatMap((a) => (a.imageDataUrl ? [a.imageDataUrl] : []));
  for (const url of pictures) {
    expect(bytesOf(url).includes('Exif')).toBe(false);
    expect(bytesOf(url).includes(SECRET)).toBe(false);
  }
  expect(saved.includes(SECRET)).toBe(false);
  return pictures;
}

test.beforeEach(async ({ page }) => {
  await installFakeSavePicker(page);
});

test('a photo added to a page is saved without its place, the right way up', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  const jpeg = await photo(page);
  await page
    .locator('input[type=file][accept="image/*"]')
    .first()
    .setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  const [picture, ...more] = await savedPictures(page);
  expect(more).toEqual([]);
  expect(await sizeOf(page, picture)).toEqual([20, 40]);
});

test('a signature made from a photo is saved and kept without its place', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  const jpeg = await photo(page);
  await page.getByTitle('تعديل وتوقيع').click();
  await page.getByRole('button', { name: 'توقيعي' }).first().click();
  await page.getByRole('button', { name: 'رفع صورة' }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'sign.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.locator('main img[alt="signature"]')).toHaveCount(1);
  expect(await savedPictures(page)).toHaveLength(1);
  const kept = await page.evaluate(() => localStorage.getItem('namat_saved_signatures')!);
  expect(bytesOf(JSON.parse(kept)[0]).includes(SECRET)).toBe(false);
});

test('a signature kept before is cleaned when the signatures are shown', async ({ page }) => {
  await page.goto('/');
  const dirty = dataUrlOf(await photo(page));
  await page.evaluate(
    (url) => localStorage.setItem('uts_pdf_saved_signatures', JSON.stringify([url])),
    dirty
  );
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await page.getByTitle('تعديل وتوقيع').click();
  await page.getByRole('button', { name: 'توقيعي' }).first().click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (localStorage.getItem('namat_saved_signatures') ?? '') +
          (localStorage.getItem('uts_pdf_saved_signatures') ?? '')
      )
    )
    .not.toContain(dirty.slice(23, 200));
  const kept = await page.evaluate(() => localStorage.getItem('namat_saved_signatures')!);
  expect(bytesOf(JSON.parse(kept)[0]).includes(SECRET)).toBe(false);
});

test('a PDF that was saved with such a photo loses it at the next save', async ({ page }) => {
  await page.goto('/');
  const doc = await PDFDocument.load(await makeSamplePdf(2));
  await attachEditableMetadataToPdf(
    doc,
    [
      {
        id: 'old',
        pageNumber: 1,
        type: 'image',
        x: 0.2,
        y: 0.2,
        width: 0.3,
        height: 0.3,
        color: '#000000',
        opacity: 1,
        strokeWidth: 1,
        fontSize: 16,
        imageDataUrl: dataUrlOf(await photo(page)),
        createdAt: 1,
      },
    ],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'numeric' },
    { title: 't', author: '', subject: '', keywords: '' }
  );
  const old = Buffer.from(await doc.save());
  await openPdf(page, old, 'old.pdf', 2);
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  expect(await savedPictures(page)).toHaveLength(1);
});

test('a picture that cannot be read gives a message, not an empty frame', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await page
    .locator('input[type=file][accept="image/*"]')
    .first()
    .setInputFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') });
  await expect(page.getByTestId('toast')).toHaveAttribute('data-tone', 'problem');
  await expect(page.locator('main img[alt="image"]')).toHaveCount(0);
});
