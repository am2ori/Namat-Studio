import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openPdf } from './helpers';

/** Three lines with a wide gap in between, short ones, on a page with much empty space. */
async function linesPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([500, 500]);
  ['First line of text', 'Second line of text', 'Third line of text'].forEach((line, i) =>
    page.drawText(line, { x: 50, y: 400 - i * 80, size: 20, font })
  );
  doc.addPage([500, 500]);
  return Buffer.from(await doc.save());
}

const line = async (page: Page, text: string) =>
  (await page.locator('.textLayer span', { hasText: text }).first().boundingBox())!;
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString().replace(/\s+/g, ' ').trim());

test.describe('selecting text on the page with the mouse', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('past the end of a line and between lines the selection stays, and Ctrl+C copies it', async ({
    page,
  }) => {
    await openPdf(page, await linesPdf(), 'lines.pdf', 2);
    const first = await line(page, 'First line');
    const second = await line(page, 'Second line');
    const middle = first.y + first.height / 2;

    await page.mouse.move(first.x + 1, middle);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width - 2, middle, { steps: 4 });
    // into the empty space at the end of the line
    await page.mouse.move(first.x + first.width + 150, middle, { steps: 6 });
    expect(await selected(page)).toMatch(/^First line of text$/);
    // into the gap below the line
    await page.mouse.move(first.x + first.width - 4, (first.y + first.height + second.y) / 2, { steps: 4 });
    expect(await selected(page)).toMatch(/^First line of text$/);
    // onto the next line
    await page.mouse.move(second.x + second.width - 2, second.y + second.height / 2, { steps: 4 });
    expect(await selected(page)).toMatch(/^First line of text ?Second line of text$/);
    // and back up to the first one
    await page.mouse.move(first.x + first.width - 2, middle, { steps: 4 });
    await page.mouse.move(first.x + first.width + 40, middle, { steps: 2 });
    await page.mouse.up();
    expect(await selected(page)).toMatch(/^First line of text$/);

    await page.keyboard.press('Control+c');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^First line of text$/);

    // a click elsewhere lets it go
    await page.mouse.click(first.x + first.width + 150, middle + 40);
    expect(await selected(page)).toBe('');
  });

  test('selecting backwards, from right to left and upwards', async ({ page }) => {
    await openPdf(page, await linesPdf(), 'lines.pdf', 2);
    const second = await line(page, 'Second line');
    const third = await line(page, 'Third line');
    await page.mouse.move(third.x + third.width - 1, third.y + third.height / 2);
    await page.mouse.down();
    await page.mouse.move(third.x + 2, third.y + third.height / 2, { steps: 4 });
    await page.mouse.move(third.x - 40, third.y + third.height / 2, { steps: 4 });
    expect(await selected(page)).toMatch(/^Third line of text$/);
    await page.mouse.move(second.x + 1, second.y + second.height / 2, { steps: 5 });
    expect(await selected(page)).toMatch(/^Second line of text ?Third line of text$/);
    await page.mouse.up();
  });

  test('a quick movement past the end of a line takes its last letters too', async ({ page }) => {
    await openPdf(page, await linesPdf(), 'lines.pdf', 2);
    const { x, y, width, height } = await line(page, 'Second line');
    for (const [from, to] of [
      [x + 1, x + width + 8],
      [x + 1, x + width + 200],
      [x + width - 1, x - 8],
      [x + width - 1, x - 30],
    ]) {
      await page.mouse.move(from, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(from + (to - from) * 0.6, y + height / 2);
      await page.mouse.move(to, y + height / 2);
      await page.mouse.up();
      expect(await selected(page), `from ${from} to ${to}`).toBe('Second line of text');
    }
  });
});
