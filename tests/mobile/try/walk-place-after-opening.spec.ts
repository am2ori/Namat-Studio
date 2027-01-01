/**
 * Read far down in a long document, open another file, go back to the first: now and then (about one time in two on a
 * tablet) it stands dozens of pages earlier, while the page number still names the page that was read.
 */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, openFiles, start, test } from '../helpers';

async function pages(name: string, count: number) {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= count; n++) doc.addPage([595, 842]).drawText(`Page ${n}`, { x: 60, y: 760, size: 30 });
  return { name, bytes: Buffer.from(await doc.save()) };
}

test('the place is still there after another file was opened', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await start(page, 'en');
  await openFiles(page, 'en', [await pages('long.pdf', 420)]);
  await drawn(page);
  const title = page.getByRole('heading', { level: 1 });
  const top = () =>
    page.getByTestId('reading-area').evaluate((area) => {
      const line = area.getBoundingClientRect().top + area.clientHeight * 0.1;
      const sheet = [...area.querySelectorAll<HTMLElement>('[data-page-number]')].find(
        (s) => s.getBoundingClientRect().bottom > line
      );
      return Number(sheet?.dataset.pageNumber);
    });
  for (let i = 1; i <= 8; i++) {
    await page.getByTestId('page-chip').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('textbox').fill('200');
    await page.getByRole('dialog').getByRole('textbox').press('Enter');
    await expect.poll(top).toBe(200);
    await page.getByTestId('reading-area').evaluate((area) => area.scrollBy(0, 333));
    await page.waitForTimeout(600);
    await openFiles(page, 'en', [await pages(`short-${i}.pdf`, 4)]);
    await expect(title).toContainText(`short-${i}`);
    await page.waitForTimeout(1500);
    await title.getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', { name: /^long/ }).first().click();
    await page.waitForTimeout(2000);
    expect(await top(), `return ${i}`).toBe(200);
  }
});
