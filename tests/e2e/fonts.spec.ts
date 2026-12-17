import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('Arabic fonts are self-hosted: no third-party requests and the fonts really load', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) && !['data:', 'blob:'].includes(url.protocol)) {
      external.push(r.url());
    }
  });

  await openPdf(page, await makeSamplePdf(3));
  await page.waitForTimeout(500);

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    const probe = 'أبجد abc';
    return {
      tajawal700: document.fonts.check('700 16px Tajawal', probe),
      tajawal800: document.fonts.check('800 16px Tajawal', probe),
      cairo800: document.fonts.check('800 16px Cairo', probe),
      families: [
        ...new Set(
          [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/"/g, ''))
        ),
      ],
    };
  });

  expect(external).toEqual([]);
  expect(loaded.tajawal700).toBe(true);
  expect(loaded.tajawal800).toBe(true);
  expect(loaded.cairo800).toBe(true);
  expect(loaded.families).toEqual(expect.arrayContaining(['Tajawal', 'Cairo']));
});
