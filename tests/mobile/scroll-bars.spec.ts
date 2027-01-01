/**
 * At "fit width" the page is as wide as the reading area: nothing to scroll sideways. The bars that Android's web view
 * draws for scrollbar rules take room, which this Chromium does not copy: those rules are refused in the built styles by
 * `scripts/check-mobile-page.mjs`.
 */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, start, test } from './helpers';

const sideways = (page: Page) =>
  page.getByTestId('reading-area').evaluate((area) => area.scrollWidth - area.clientWidth);

for (const lang of LANGS) {
  for (const [device, width, height] of [
    ['phone', 360, 640],
    ['tablet', 1280, 800],
    ['tablet upright', 768, 1024],
  ] as const) {
    test(`no sideways scroll at fit width, ${device} (${lang})`, async ({ page, samples }) => {
      await page.setViewportSize({ width, height });
      await start(page, lang);
      await openSample(page, lang, samples);
      // Two pages side by side on a phone are not looked at: they stop at a smallest zoom and stay wider than the window.
      for (const mode of device === 'phone' ? [null] : [null, /^(Two pages|صفحتان)$/]) {
        await page.getByRole('button', { name: /^(More|المزيد)$/ }).click();
        if (mode) await page.getByRole('button', { name: mode }).click();
        await page.getByRole('button', { name: /^(Fit width|ملاءمة العرض)$/ }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await drawn(page);
        await expect.poll(() => sideways(page)).toBe(0);
        // Nor is the window itself wider, and no bar takes room in the reading area.
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        expect(
          await page
            .getByTestId('reading-area')
            .evaluate((area) => [
              (area as HTMLElement).offsetWidth - area.clientWidth,
              (area as HTMLElement).offsetHeight - area.clientHeight,
            ])
        ).toEqual([0, 0]);
      }
    });
  }
}
