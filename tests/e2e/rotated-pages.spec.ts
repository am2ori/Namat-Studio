import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts, degrees, grayscale } from 'pdf-lib';
import { installFakeSavePicker, openPdf, readSaves } from './helpers';

// A page with /Rotate 90, 180 or 270 is shown turned. What the user draws on it must land in the same
// place, the right way up, in the saved file.

async function makeRotatedPdf(angle: 0 | 90 | 180 | 270): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i++) {
    const page = doc.addPage([400, 300]);
    if (i === 1) {
      // Page 1 carries no text on purpose: the check below looks for coloured pixels, and on machines that
      // anti-alias text with LCD sub-pixels (the CI runners) the edges of letters are coloured too.
      page.drawRectangle({ x: 50, y: 140, width: 60, height: 20, color: grayscale(0.5) });
      page.setRotation(degrees(angle));
    } else {
      page.drawText(`Rotated page ${i}`, { x: 50, y: 150, size: 24, font });
    }
  }
  return Buffer.from(await doc.save());
}

const frame = (page: Page) => page.locator('main [data-page-number="1"]');

/** Bounding box of everything that is not white on page 1's canvas, as fractions of the canvas size. */
async function inkBounds(page: Page, ignoreMarginPx = 0) {
  return page.evaluate(
    ({ ignoreMarginPx }) => {
      const canvas = document.querySelector('main [data-page-number="1"] canvas') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d')!;
      const { width, height } = canvas;
      const data = ctx.getImageData(0, 0, width, height).data;
      let minX = width,
        minY = height,
        maxX = -1,
        maxY = -1;
      for (let y = ignoreMarginPx; y < height - ignoreMarginPx; y++) {
        for (let x = ignoreMarginPx; x < width - ignoreMarginPx; x++) {
          const i = (y * width + x) * 4;
          // the rectangle is drawn in the default annotation colour: look for strongly coloured pixels
          const r = data[i],
            g = data[i + 1],
            b = data[i + 2];
          const colourful = Math.max(r, g, b) - Math.min(r, g, b) > 60;
          if (colourful) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      return maxX < 0 ? null : { x0: minX / width, y0: minY / height, x1: maxX / width, y1: maxY / height };
    },
    { ignoreMarginPx }
  );
}

for (const angle of [0, 90, 180, 270] as const) {
  test(`a rectangle drawn on a page rotated ${angle}° is saved in the same place`, async ({ page }) => {
    await installFakeSavePicker(page);
    await openPdf(page, await makeRotatedPdf(angle), 'rot.pdf', 2);
    await page
      .locator('div.z-30.shadow-sm.shrink-0.border-b')
      .first()
      .getByRole('button', { name: 'تعديل وتوقيع' })
      .click();
    await page
      .locator('div.z-30.shadow-sm.shrink-0.border-b')
      .first()
      .locator('button:has(svg.lucide-square)')
      .first()
      .click();

    // drag a rectangle in the top-left area of the page as the user sees it
    const box = (await frame(page).boundingBox())!;
    const from = { x: box.x + box.width * 0.1, y: box.y + box.height * 0.1 };
    const to = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.25 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 10 });
    await page.mouse.up();

    await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByTitle('خيارات الحفظ').click();
    await page.getByRole('button', { name: /تصدير نسخة مسطّحة نهائية/ }).click();
    await expect.poll(async () => (await readSaves(page)).length).toBe(1);
    const saved = (await readSaves(page))[0];

    // open what was saved: the rectangle is part of the page now
    await page.goto('/');
    await openPdf(page, saved, 'saved.pdf', 2);
    await expect(frame(page).locator('canvas')).toBeVisible();
    await page.waitForTimeout(500);
    const ink = await inkBounds(page);
    expect(ink, 'a coloured rectangle is visible on the saved page').not.toBeNull();
    const tol = 0.04;
    expect(ink!.x0).toBeGreaterThan(0.1 - tol);
    expect(ink!.x0).toBeLessThan(0.1 + tol);
    expect(ink!.y0).toBeGreaterThan(0.1 - tol);
    expect(ink!.y0).toBeLessThan(0.1 + tol);
    expect(ink!.x1).toBeGreaterThan(0.4 - tol);
    expect(ink!.x1).toBeLessThan(0.4 + tol);
    expect(ink!.y1).toBeGreaterThan(0.25 - tol);
    expect(ink!.y1).toBeLessThan(0.25 + tol);
  });
}
