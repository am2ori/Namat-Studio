import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openPdf } from './helpers';

// "Two pages" with "fit page" goes by the pair: the higher of its pages, whichever of the two is the current one.

const area = (page: Page) => page.getByLabel('منطقة عرض المستند');

const pair = (page: Page) =>
  area(page).evaluate((view) => {
    const boxes = [1, 2].map((n) => view.querySelector(`[data-page-number="${n}"]`)!.getBoundingClientRect());
    return {
      below: Math.round(Math.max(...boxes.map((b) => b.bottom)) - view.getBoundingClientRect().bottom),
      widths: boxes.map((b) => Math.round(b.width)),
    };
  });

test('"fit page" shows both pages of a pair whole', async ({ page }) => {
  const doc = await PDFDocument.create();
  for (const size of [
    [595, 842],
    [842, 1191],
    [595, 842],
  ] as [number, number][])
    doc.addPage(size);
  await page.addInitScript(() => localStorage.setItem('namat_view_mode', 'two-page'));
  await openPdf(page, Buffer.from(await doc.save()), 'two.pdf', 3);
  await page.getByRole('button', { name: 'ملاءمة الصفحة كاملة', exact: true }).click();
  await expect.poll(async () => (await pair(page)).below).toBeLessThanOrEqual(0);
  const first = (await pair(page)).widths;
  await page.keyboard.press('PageDown');
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await expect.poll(() => pair(page)).toMatchObject({ widths: first });
});
