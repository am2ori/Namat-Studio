import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

const PAGE_INPUT = 'input[title="اكتب رقم الصفحة واضغط Enter"], input[aria-label="اكتب رقم الصفحة واضغط Enter"], input[placeholder="اكتب رقم الصفحة واضغط Enter"]';

async function goToPage(page: import('@playwright/test').Page, n: number) {
  const input = page.locator(PAGE_INPUT).first();
  await input.fill(String(n));
  await input.press('Enter');
}

test.describe('recent files', () => {
  test('turning pages rewrites only the small record, never the PDF bytes', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__idbPuts = { recent_meta: 0, recent_blobs: 0 };
      const originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: [any, IDBValidKey?]) {
        const counts = (window as any).__idbPuts;
        if (this.name in counts) counts[this.name]++;
        return originalPut.apply(this, args);
      };
    });
    await openPdf(page, await makeSamplePdf(3));
    await page.waitForTimeout(1800); // the app saves ~1.2 s after the last change
    const afterOpen = await page.evaluate(() => ({ ...(window as any).__idbPuts }));
    expect(afterOpen.recent_blobs).toBeGreaterThan(0);

    await goToPage(page, 2);
    await page.waitForTimeout(1800);
    await goToPage(page, 3);
    await page.waitForTimeout(1800);
    const afterPaging = await page.evaluate(() => ({ ...(window as any).__idbPuts }));

    expect(afterPaging.recent_meta).toBeGreaterThan(afterOpen.recent_meta); // progress is remembered...
    expect(afterPaging.recent_blobs).toBe(afterOpen.recent_blobs); // ...without re-writing the PDF
  });

  test('a file can be reopened from the start screen after a reload, on the page where it stopped', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(3));
    await goToPage(page, 3);
    await page.waitForTimeout(1800);

    await page.reload();
    await page.getByText('sample.pdf').first().click();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('3 / 3').first()).toBeVisible();
  });
});
