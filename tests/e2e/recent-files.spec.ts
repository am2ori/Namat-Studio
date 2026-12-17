import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf, type TestWindow } from './helpers';

const PAGE_INPUT =
  'input[title="اكتب رقم الصفحة واضغط Enter"], input[aria-label="اكتب رقم الصفحة واضغط Enter"], input[placeholder="اكتب رقم الصفحة واضغط Enter"]';

async function goToPage(page: import('@playwright/test').Page, n: number) {
  const input = page.locator(PAGE_INPUT).first();
  await input.fill(String(n));
  await input.press('Enter');
}

test.describe('recent files', () => {
  test('turning pages rewrites only the small record, never the PDF bytes', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as TestWindow;
      w.__idbPuts = { recent_meta: 0, recent_blobs: 0 };
      const originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
        const counts = w.__idbPuts;
        if (this.name in counts) counts[this.name]++;
        return originalPut.apply(this, args);
      };
    });
    await openPdf(page, await makeSamplePdf(3));
    await page.waitForTimeout(1800); // the app saves ~1.2 s after the last change
    const afterOpen = await page.evaluate(() => ({ ...(window as unknown as TestWindow).__idbPuts }));
    expect(afterOpen.recent_blobs).toBeGreaterThan(0);

    await goToPage(page, 2);
    await page.waitForTimeout(1800);
    await goToPage(page, 3);
    await page.waitForTimeout(1800);
    const afterPaging = await page.evaluate(() => ({ ...(window as unknown as TestWindow).__idbPuts }));

    expect(afterPaging.recent_meta).toBeGreaterThan(afterOpen.recent_meta); // progress is remembered...
    expect(afterPaging.recent_blobs).toBe(afterOpen.recent_blobs); // ...without re-writing the PDF
  });

  test('a file can be reopened from the start screen after a reload, on the page where it stopped', async ({
    page,
  }) => {
    await openPdf(page, await makeSamplePdf(3));
    await goToPage(page, 3);
    await page.waitForTimeout(1800);

    await page.reload();
    await page.getByText('sample.pdf').first().click();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('3 / 3').first()).toBeVisible();
  });
  test('two different files with the same name keep separate entries; the same file does not duplicate', async ({
    page,
  }) => {
    const twoPages = await makeSamplePdf(2);
    const fourPages = await makeSamplePdf(4);

    await openPdf(page, twoPages, 'document.pdf', 2);
    await page.waitForTimeout(1800);
    await openPdf(page, fourPages, 'document.pdf', 4);
    await page.waitForTimeout(1800);
    await openPdf(page, twoPages, 'document.pdf', 2); // the very same first file again
    await page.waitForTimeout(1800);

    await page.reload();
    const cards = page.locator('div.cursor-pointer', { hasText: 'document.pdf' });
    await expect(cards).toHaveCount(2); // not 1 (overwritten) and not 3 (duplicated)
    await expect(cards.filter({ hasText: '2 صفحات' })).toHaveCount(1);
    await expect(cards.filter({ hasText: '4 صفحات' })).toHaveCount(1);

    // each entry reopens its own content
    await cards.filter({ hasText: '4 صفحات' }).click();
    await expect(page.getByText('1 / 4').first()).toBeVisible();
  });

  test('asks the browser to keep the stored files (persistent storage)', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as TestWindow;
      w.__persistCalls = 0;
      Object.assign(navigator.storage, {
        persist: async () => {
          w.__persistCalls++;
          return true;
        },
        persisted: async () => false,
      });
    });
    await openPdf(page, await makeSamplePdf(2), 'keep.pdf', 2);
    await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__persistCalls)).toBe(1);
  });
});
