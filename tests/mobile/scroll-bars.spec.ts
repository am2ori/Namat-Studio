/**
 * At "fit width" the page is as wide as the reading area: nothing to scroll sideways. The bars that Android's web view
 * draws for scrollbar rules take room, which this Chromium does not copy: those rules are refused in the built styles by
 * `scripts/check-mobile-page.mjs`.
 */
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, openFiles, openSample, start, test } from './helpers';

const sideways = (page: Page) =>
  page.getByTestId('reading-area').evaluate((area) => area.scrollWidth - area.clientWidth);

/** A4, A4 on its side's big brother (A3 lying), a small page, and A4 again. */
async function mixed() {
  const doc = await PDFDocument.create();
  for (const size of [
    [595, 842],
    [1191, 842],
    [300, 400],
    [595, 842],
  ] as [number, number][])
    doc.addPage(size);
  return Buffer.from(await doc.save());
}

const VIEWS = {
  continuous: /^(Continuous|تمرير مستمر)$/,
  single: /^(Page by page|صفحة بصفحة)$/,
  two: /^(Two pages|صفحتان)$/,
};

async function show(page: Page, view: RegExp) {
  await page.getByRole('button', { name: /^(More|المزيد)$/ }).click();
  await page.getByRole('button', { name: view }).click();
  await page.getByRole('button', { name: /^(Fit width|ملاءمة العرض)$/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

const SIZES = [
  [320, 640],
  [360, 640],
  [640, 320],
  [768, 1024],
  [1280, 800],
] as const;

for (const lang of LANGS) {
  for (const [width, height] of SIZES) {
    test(`no sideways scroll at fit width in any view, ${width}x${height} (${lang})`, async ({
      page,
      samples,
    }) => {
      await page.setViewportSize({ width, height });
      await start(page, lang);
      await openSample(page, lang, samples);
      for (const view of Object.values(VIEWS)) {
        await show(page, view);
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

    test(`nor with pages of different sizes, ${width}x${height} (${lang})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await start(page, lang);
      await openFiles(page, lang, [{ name: 'mixed.pdf', bytes: await mixed() }]);
      await drawn(page);
      for (const view of Object.values(VIEWS)) {
        await show(page, view);
        // The wide page is the second: by itself, in the pair and in the column.
        for (const number of [2, 3]) {
          await page.getByTestId('page-chip').click();
          await page.getByRole('dialog').getByRole('textbox').fill(String(number));
          await page.getByRole('dialog').getByRole('textbox').press('Enter');
          await expect(page.getByRole('dialog')).toHaveCount(0);
          await drawn(page, number);
          await expect.poll(() => sideways(page)).toBe(0);
        }
      }
    });
  }
}
