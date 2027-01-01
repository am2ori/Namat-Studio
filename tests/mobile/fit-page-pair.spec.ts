/** "Two pages" with "Fit page": both pages whole, whatever their heights, and the same after "next page" in the pair. */
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, openFiles, start, test } from './helpers';

async function documentOfTwoHeights() {
  const doc = await PDFDocument.create();
  for (const size of [
    [595, 842],
    [842, 1191],
    [595, 842],
  ] as [number, number][])
    doc.addPage(size);
  return Buffer.from(await doc.save());
}

const pair = (page: Page) =>
  page.getByTestId('reading-area').evaluate((area) => {
    const view = area.getBoundingClientRect();
    const boxes = [1, 2].map((n) => area.querySelector(`[data-page-number="${n}"]`)!.getBoundingClientRect());
    return {
      below: Math.round(Math.max(...boxes.map((b) => b.bottom)) - view.bottom),
      widths: boxes.map((b) => Math.round(b.width)),
    };
  });

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 844, height: 390 },
]) {
  test(`fit page shows both pages of a pair whole, ${viewport.width} wide`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await start(page, 'en');
    await openFiles(page, 'en', [{ name: 'two.pdf', bytes: await documentOfTwoHeights() }]);
    await drawn(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Two pages', exact: true }).click();
    await page.getByRole('button', { name: 'Fit page', exact: true }).click();
    await drawn(page, 2);
    await expect.poll(async () => (await pair(page)).below).toBeLessThanOrEqual(0);
    const first = (await pair(page)).widths;
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(page.getByTestId('page-chip')).toContainText('2 / 3');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect.poll(() => pair(page)).toMatchObject({ widths: first });
    expect((await pair(page)).below).toBeLessThanOrEqual(0);
  });
}
