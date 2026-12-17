import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';

/** Counts page canvases that currently hold real pixels (placeholders have width 0 or the 300x150 default). */
const renderedCanvases = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    let n = 0;
    for (const c of document.querySelectorAll('main canvas')) {
      if (c.width > 300 || c.height > 150) n++;
    }
    return n;
  });

async function makeBigPdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText(`Page ${i}`, { x: 60, y: 760, size: 32, font });
  }
  return Buffer.from(await doc.save());
}

test('long documents keep only the pages near the viewport rendered', async ({ page }) => {
  const total = 120;
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'long.pdf',
    mimeType: 'application/pdf',
    buffer: await makeBigPdf(total),
  });
  await page.getByText(`1 / ${total}`).first().waitFor();
  await expect.poll(() => renderedCanvases(page)).toBeGreaterThan(0);

  // Scroll through the whole document; the number of live canvases must never grow with it.
  let peak = 0;
  for (let i = 0; i < 110; i++) {
    await page.evaluate(() => document.querySelector('main')!.scrollBy(0, 1000));
    await page.waitForTimeout(30);
    peak = Math.max(peak, await renderedCanvases(page));
  }
  await page.waitForTimeout(800);
  const atEnd = await renderedCanvases(page);
  expect(peak).toBeLessThan(15);
  expect(atEnd).toBeGreaterThan(0);
  expect(atEnd).toBeLessThan(15);

  // Scrolling back up must bring the first page back (it was freed, not lost).
  await page.evaluate(() => document.querySelector('main')!.scrollTo(0, 0));
  await expect
    .poll(() =>
      page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('main [data-page-number="1"] canvas');
        return !!c && c.width > 300;
      })
    )
    .toBe(true);
});
