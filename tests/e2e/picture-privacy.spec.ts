/**
 * A picture that is put on a page must not carry along what the camera wrote into it (where and when it was taken): the
 * saved PDF holds the picture, and everyone who gets the PDF can take it out.
 */
import { expect, test, type Page } from '@playwright/test';
import { decodePDFRawStream, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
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

test('a save at the very moment a signature comes onto the page holds the signature', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  const jpeg = await photo(page);
  await page.getByTitle('تعديل وتوقيع').click();
  await page.getByRole('button', { name: 'توقيعي' }).first().click();
  await page.getByRole('button', { name: 'رفع صورة' }).click();
  await page.evaluate(() => {
    const looking = new MutationObserver(() => {
      if (!document.querySelector('main img[alt="signature"]')) return;
      looking.disconnect();
      // Closing the page at that moment asks, too.
      const closing = new Event('beforeunload', { cancelable: true });
      document.title = window.dispatchEvent(closing) ? 'closes' : 'asks';
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true }));
    });
    looking.observe(document.body, { childList: true, subtree: true });
  });
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'sign.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  expect(await page.title()).toBe('asks');
  const state = (await extractEditablePdfState(new Uint8Array((await readSaves(page))[0])))!;
  expect(state.envelope.annotations).toHaveLength(1);
});

/** Where on a page of the saved file something was drawn over it, in parts of the page's width and height. */
async function drawnOver(saved: Buffer, pageIndex = 0) {
  const doc = await PDFDocument.load(saved);
  const pictures = doc.getPage(pageIndex).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict);
  const overlay = pictures
    .values()
    .map((ref) => doc.context.lookup(ref))
    .find((it): it is PDFRawStream => it instanceof PDFRawStream && it.dict.has(PDFName.of('SMask')))!;
  const mask = overlay.dict.lookup(PDFName.of('SMask')) as PDFRawStream;
  const [width, height] = ['Width', 'Height'].map((key) => Number(mask.dict.get(PDFName.of(key))));
  const opaque = decodePDFRawStream(mask).decode();
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (opaque[y * width + x] > 128) {
        [left, right] = [Math.min(left, x), Math.max(right, x + 1)];
        [top, bottom] = [Math.min(top, y), Math.max(bottom, y + 1)];
      }
  return { width: right - left, height: bottom - top };
}

test('a picture has its own shape in the saved file, as on the screen', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  const jpeg = await photo(page); // stands upright: 20 x 40
  await page
    .locator('input[type=file][accept="image/*"]')
    .first()
    .setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: jpeg });
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  await savedPictures(page);
  const drawn = await drawnOver((await readSaves(page)).at(-1)!);
  expect(drawn.width / drawn.height).toBeCloseTo(20 / 40, 1);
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

/** A document as the app saved it before, with one picture mark. */
async function savedBefore(imageDataUrl: string): Promise<Buffer> {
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
        imageDataUrl,
        createdAt: 1,
      },
    ],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'numeric' },
    { title: 't', author: '', subject: '', keywords: '' }
  );
  return Buffer.from(await doc.save());
}

test('a PDF that was saved with such a photo loses it at the next save', async ({ page }) => {
  await page.goto('/');
  const old = await savedBefore(dataUrlOf(await photo(page)));
  await openPdf(page, old, 'old.pdf', 2);
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  expect(await savedPictures(page)).toHaveLength(1);
});

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 10"><rect width="20" height="10" fill="#c33"/></svg>';
const svgUrl = `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`;
const kept = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('namat_saved_signatures') ?? '[]') as string[]);
const signatures = async (page: Page) => {
  await page.getByTitle('تعديل وتوقيع').click();
  await page.getByRole('button', { name: 'توقيعي' }).first().click();
};
const offered = (page: Page) => page.getByRole('dialog').locator('img[alt="Saved signature"]');

test('a drawing (SVG) can be put on a page, large enough to stay sharp', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await page
    .locator('input[type=file][accept="image/*"]')
    .first()
    .setInputFiles({ name: 'mark.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(SVG) });
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  const [picture] = await savedPictures(page);
  expect(picture.startsWith('data:image/png')).toBe(true); // it has see-through parts
  expect(await sizeOf(page, picture)).toEqual([2400, 800]);
});

test('a signature kept as SVG stays and is offered', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((url) => localStorage.setItem('namat_saved_signatures', JSON.stringify([url])), svgUrl);
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await signatures(page);
  await expect(offered(page)).toHaveCount(1);
  expect(await kept(page)).toHaveLength(1);
});

test('an SVG mark in a document saved before stays on the page', async ({ page }) => {
  await page.goto('/');
  await openPdf(page, await savedBefore(svgUrl), 'old.pdf', 2);
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
});

test('a signature that cannot be cleaned stays kept and is not offered', async ({ page }) => {
  await page.goto('/');
  const broken = 'data:image/jpeg;base64,bm90IGEgcGljdHVyZQ==';
  await page.evaluate((url) => localStorage.setItem('namat_saved_signatures', JSON.stringify([url])), broken);
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  const refused = page.waitForEvent('console', (m) => m.text().includes('Could not clean a signature'));
  await signatures(page);
  await refused;
  await expect(offered(page)).toHaveCount(0);
  expect(await kept(page)).toEqual([broken]);
});

test('where the canvas writes blocks of its own (as on iPhone), a drawn signature is still offered', async ({
  page,
}) => {
  // As WebKit does: an EXIF chunk into every PNG a canvas hands out, after the header chunk.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (type?: string, quality?: number) {
      const url = original.call(this, type, quality);
      if (!url.startsWith('data:image/png')) return url;
      const bytes = atob(url.split(',')[1]);
      const chunk = '\0\0\0\x04eXIfExif\0\0\0\0';
      return `data:image/png;base64,${btoa(bytes.slice(0, 33) + chunk + bytes.slice(33))}`;
    };
  });
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await signatures(page);
  const pad = (await page.getByRole('dialog').locator('canvas').boundingBox())!;
  await page.mouse.move(pad.x + 30, pad.y + 40);
  await page.mouse.down();
  await page.mouse.move(pad.x + 150, pad.y + 70, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'اعتماد وإدراج التوقيع في الصفحة' }).click();
  await page.getByRole('button', { name: 'توقيعي' }).first().click();
  await expect(offered(page)).toHaveCount(1);
  const [signature] = await kept(page);
  expect(bytesOf(signature).includes('eXIf')).toBe(false);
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

test('a signature from a large photo is kept small, so that it fits where it is kept', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  // Noise does not compress: the worst a photo can be.
  const noise = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 4032;
    canvas.height = 3024;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    let seed = 1;
    for (let i = 0; i < image.data.length; i++) {
      seed = (seed * 48271) % 2147483647;
      image.data[i] = i % 4 === 3 ? 255 : seed % 256;
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.95).split(',')[1];
  });
  await signatures(page);
  await page.getByRole('button', { name: 'رفع صورة' }).click();
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .setInputFiles({ name: 'sign.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(noise, 'base64') });
  await expect(page.locator('main img[alt="signature"]')).toHaveCount(1);
  const [signature] = await kept(page);
  expect(signature.length).toBeLessThanOrEqual(1_000_000);
  expect(Math.max(...(await sizeOf(page, signature)))).toBeLessThanOrEqual(1200);
});

test('a signature under the old name stays there when there is no room to move it', async ({ page }) => {
  await page.goto('/');
  const dirty = dataUrlOf(await photo(page));
  await page.evaluate(
    (url) => localStorage.setItem('uts_pdf_saved_signatures', JSON.stringify([url])),
    dirty
  );
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'namat_saved_signatures') throw new DOMException('full', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await signatures(page);
  await expect(page.getByTestId('toast')).toHaveAttribute('data-tone', 'problem');
  expect(await page.evaluate(() => localStorage.getItem('uts_pdf_saved_signatures'))).toContain(dirty);
});
