/** The date inside a stamp, and what is said of an empty file. */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, openFiles, start, test } from './helpers';

test('the date inside an English stamp is written in the digits of English', async ({ page }) => {
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const words: string[] = [];
    Object.assign(window, { drawnWords: words });
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      words.push(text);
      return draw.call(this, text, x, y);
    };
  });
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  await start(page, 'en', 1, { waiting: [{ name: 'a.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
  await page.getByRole('button', { name: 'Fill & sign', exact: true }).click();
  await page.getByRole('button', { name: 'Stamp', exact: true }).click();
  await page.getByRole('button', { name: /APPROVED/ }).click();
  const words = await page.evaluate(() => (window as unknown as { drawnWords: string[] }).drawnWords);
  expect(words).toContain('APPROVED ✓');
  expect(words.some((w) => /^\d{2}\/\d{2}\/\d{4}$/.test(w))).toBe(true);
});

test('an empty file is not said to have been moved or deleted', async ({ page, errors }) => {
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'empty.pdf', bytes: Buffer.alloc(0) }]);
  const said = await page.getByTestId('toast').innerText();
  expect(said).not.toContain('moved or deleted');
  errors.length = 0;
});
