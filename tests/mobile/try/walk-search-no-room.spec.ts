/**
 * With the largest letters on a small phone the five buttons of the reading bar stay under the search row in three
 * rows: less than 50 px of the page are left in Arabic, and the word that was found is not among them.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, openFiles, start, test } from '../helpers';

test('the word that was found is on the screen, with the largest letters', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = doc.addPage([595, 842]);
  sheet.drawText('Quince notebook', { x: 60, y: 770, size: 20, font });
  sheet.drawText('The well stands by the quince tree.', { x: 60, y: 600, size: 14, font });
  await page.setViewportSize({ width: 320, height: 568 });
  await start(page, 'ar', 2);
  await openFiles(page, 'ar', [{ name: 'notebook.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  await page.keyboard.type('well');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('search-counter')).toContainText('1');
  await page.waitForTimeout(1000);
  await expect(page.getByTestId('reading-area').locator('mark').first()).toBeInViewport({ ratio: 1 });
});
