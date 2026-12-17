import { test, expect } from '@playwright/test';
import { makeSamplePdf } from './helpers';

test('300-page benchmark: opens quickly, keeps live canvases bounded while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const bigPdf = await makeSamplePdf(300);

  await page.goto('/');
  const t0 = Date.now();
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'benchmark-300p.pdf',
    mimeType: 'application/pdf',
    buffer: bigPdf,
  });
  await page.getByText('1 / 300').first().waitFor({ timeout: 10000 });
  await expect(page.locator('main [data-page-number="1"] canvas')).toBeVisible();
  const firstPageMs = Date.now() - t0;
  // Generous CI threshold (measured < 600ms locally; fail if a regression causes full-doc rendering)
  expect(firstPageMs).toBeLessThan(8000);

  // Scroll near the middle and end, ensuring windowed rendering keeps painted canvases bounded
  await page.evaluate(() => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight * 0.5;
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight * 0.95;
  });
  await page.waitForTimeout(400);

  const paintedCanvases = await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('main canvas')) as HTMLCanvasElement[];
    return canvases.filter((c) => c.width > 0 && c.height > 0).length;
  });
  expect(paintedCanvases).toBeGreaterThan(0);
  expect(paintedCanvases).toBeLessThan(15);
});
