import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { attachEditableMetadataToPdf, extractEditablePdfState } from '../../src/services/editablePdf';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

// A new picture lands in the part of the page that is on the screen, in its own shape, and is saved as it is shown.

test('a picture lands where the person is looking, in its own shape, on a zoomed page', async ({ page }) => {
  await installFakeSavePicker(page);
  await page.setViewportSize({ width: 1400, height: 700 });
  const doc = await PDFDocument.create();
  doc.addPage([400, 1600]);
  doc.addPage([400, 1600]);
  await openPdf(page, Buffer.from(await doc.save()), 'long.pdf', 2);
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  const sheet = page.locator('[data-page-number="1"]').first();
  // The middle of the long page.
  await sheet.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 100;
    canvas.getContext('2d')!.fillRect(0, 0, 300, 100);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page
    .locator('input[type=file][accept="image/*"]')
    .first()
    .setInputFiles({ name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const picture = page.locator('main img[alt="image"]');
  await expect(picture).toHaveCount(1);
  await expect(picture).toBeInViewport({ ratio: 1 });
  const box = (await picture.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(3, 1);

  // Dragged at its corner, mostly sideways: it grows in its own shape.
  const corner = (await page.getByTitle('اسحب لتكبير أو تصغير الإطار').boundingBox())!;
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(corner.x + 80, corner.y + 6, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await picture.boundingBox())!.width).toBeGreaterThan(box.width + 40);
  const grown = (await picture.boundingBox())!;
  expect(grown.width / grown.height).toBeCloseTo(3, 1);

  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBeGreaterThan(0);
  const state = (await extractEditablePdfState(new Uint8Array((await readSaves(page))[0])))!;
  const [mark] = state.envelope.annotations;
  expect((mark.width * 400) / (mark.height * 1600)).toBeCloseTo(3, 1);
  expect(mark.y).toBeGreaterThan(0.3);
  expect(mark.y).toBeLessThan(0.7);
});

test('a picture in a box of another shape is saved as it is shown, not stretched', async ({ page }) => {
  await installFakeSavePicker(page);
  // How the pictures are drawn into the layer that goes into the file.
  await page.addInitScript(() => {
    const w = window as unknown as { __drawn: number[] };
    w.__drawn = [];
    const draw = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: unknown[]) {
      const [source, , , width, height] = args as [unknown, number, number, number, number];
      if (source instanceof HTMLImageElement && source.naturalWidth === 300) w.__drawn.push(width / height);
      draw.apply(this, args);
    } as typeof CanvasRenderingContext2D.prototype.drawImage;
  });
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 100;
    canvas.getContext('2d')!.fillRect(0, 0, 300, 100);
    return canvas.toDataURL('image/png');
  });
  const doc = await PDFDocument.load(await makeSamplePdf(2));
  const mark = { id: 'old', pageNumber: 1, type: 'image' as const, x: 0.2, y: 0.2, width: 0.3, height: 0.3 };
  await attachEditableMetadataToPdf(
    doc,
    [
      {
        ...mark,
        color: '#000000',
        opacity: 1,
        strokeWidth: 1,
        fontSize: 16,
        imageDataUrl: png,
        createdAt: 1,
      },
    ],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'numeric' },
    { title: 't', author: '', subject: '', keywords: '' }
  );
  await openPdf(page, Buffer.from(await doc.save()), 'old.pdf', 2);
  await expect(page.locator('main img[alt="image"]')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBeGreaterThan(0);
  const drawn = await page.evaluate(() => (window as unknown as { __drawn: number[] }).__drawn);
  expect(drawn.length).toBeGreaterThan(0);
  for (const shape of drawn) expect(shape).toBeCloseTo(3, 1);
});
