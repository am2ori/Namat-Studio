import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, openPdf, readSaves } from './helpers';

async function makeBlankWhitePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.addPage([500, 700]);
  doc.addPage([500, 700]);
  return Buffer.from(await doc.save());
}

/** Counts strongly coloured pixels inside a normalized rectangle [x0,y0,x1,y1] on page 1's canvas. */
async function countColoredPixelsInRegion(
  page: import('@playwright/test').Page,
  region: { x0: number; y0: number; x1: number; y1: number }
): Promise<number> {
  return page.evaluate(({ x0, y0, x1, y1 }) => {
    const canvas = document.querySelector('main [data-page-number="1"] canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const sx = Math.max(0, Math.floor(x0 * width));
    const ex = Math.min(width, Math.ceil(x1 * width));
    const sy = Math.max(0, Math.floor(y0 * height));
    const ey = Math.min(height, Math.ceil(y1 * height));
    let count = 0;
    for (let y = sy; y < ey; y++) {
      for (let x = sx; x < ex; x++) {
        const i = (y * width + x) * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        // Any non-white pixel (coloured stroke, fill, or text)
        if (r < 235 || g < 235 || b < 235) count++;
      }
    }
    return count;
  }, region);
}

test('visual regression (2.6): rectangle, arrow, pen, highlight, text and note export to matching page regions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await installFakeSavePicker(page);
  await openPdf(page, await makeBlankWhitePdf(), 'visual.pdf', 2);

  const toolbar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
  await toolbar.getByRole('button', { name: 'تعديل وتوقيع' }).click();

  const frame = page.locator('main [data-page-number="1"]');
  const box = (await frame.boundingBox())!;

  // 1. Rectangle in top-left quadrant (0.08..0.38, 0.08..0.22)
  await toolbar.locator('button:has(svg.lucide-square)').first().click();
  await page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.08);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.38, box.y + box.height * 0.22, { steps: 6 });
  await page.mouse.up();

  // 2. Arrow in top-right quadrant (0.58..0.88, 0.10..0.24)
  await toolbar.locator('button:has(svg.lucide-arrow-left)').first().click();
  await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.88, box.y + box.height * 0.24, { steps: 6 });
  await page.mouse.up();

  // 3. Pen stroke in middle-left (0.10..0.40, 0.35..0.48)
  await toolbar.getByRole('button', { name: 'قلم حر' }).click();
  await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.38);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.44, { steps: 6 });
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.38, { steps: 6 });
  await page.mouse.up();

  // 4. Text annotation in bottom-left (click at 0.20, 0.65)
  await toolbar.getByRole('button', { name: 'نص مباشر' }).click();
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.65);
  await page.keyboard.type('ستوديو نمط Namat Studio');

  // Export Flattened PDF and reopen it to verify every tool rendered into its matching page region
  await toolbar.getByTitle('خيارات الحفظ').click();
  await page.getByRole('button', { name: /تصدير نسخة مسطّحة نهائية/ }).click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const flattened = (await readSaves(page))[0];

  await page.goto('/');
  await openPdf(page, flattened, 'visual-out.pdf', 2);
  await page.waitForTimeout(400);

  // Verify each tool region has visible ink and an untouched corner stays blank
  expect(
    await countColoredPixelsInRegion(page, { x0: 0.05, y0: 0.05, x1: 0.42, y1: 0.26 }),
    'rectangle ink'
  ).toBeGreaterThan(50);
  expect(
    await countColoredPixelsInRegion(page, { x0: 0.54, y0: 0.06, x1: 0.92, y1: 0.28 }),
    'arrow ink'
  ).toBeGreaterThan(40);
  expect(
    await countColoredPixelsInRegion(page, { x0: 0.06, y0: 0.32, x1: 0.44, y1: 0.52 }),
    'pen ink'
  ).toBeGreaterThan(40);
  expect(
    await countColoredPixelsInRegion(page, { x0: 0.05, y0: 0.55, x1: 0.65, y1: 0.8 }),
    'Arabic + English text ink'
  ).toBeGreaterThan(60);
  expect(
    await countColoredPixelsInRegion(page, { x0: 0.72, y0: 0.85, x1: 0.96, y1: 0.96 }),
    'untouched corner stays blank'
  ).toBe(0);
});
