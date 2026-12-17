import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('page operations reload the document without console errors or lost pages', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });

  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(5), 'five.pdf', 5);

  // Each rotation re-opens the document in PDF.js: the previous one must be released cleanly.
  for (let i = 0; i < 3; i++) {
    await page.locator('aside button[title="تدوير"]').nth(1).click();
    await page.waitForTimeout(500);
  }

  await expect(page.getByText('1 / 5').first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('main [data-page-number="2"] canvas');
        return !!c && c.width > 300;
      })
    )
    .toBe(true);
  expect(problems).toEqual([]);
});
