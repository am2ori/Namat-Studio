/** A panel on a small phone: what it holds is all there, or is seen to go on. */
import type { Page } from '@playwright/test';
import { expect, LANGS, openSample, start, test, type Lang } from './helpers';

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

async function open(page: Page, lang: Lang, samples: Record<Lang, Buffer>, height: number, scale = 1) {
  await page.setViewportSize({ width: 360, height });
  await start(page, lang, scale);
  // With a status bar, as phones have it.
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-area-inset-top', '24px'));
  await openSample(page, lang, samples, 'fixture.pdf');
}

/** How much of what the panel holds is out of sight, and whether each of its buttons is whole and 48 high. */
const measure = (page: Page) =>
  page
    .getByRole('dialog')
    .last()
    .evaluate((sheet) => {
      const box = sheet.querySelector<HTMLElement>('[role="group"][tabindex="0"]')!;
      const edge = box.getBoundingClientRect().bottom;
      const buttons = [...box.querySelectorAll('button')].filter((b) => b.offsetHeight > 1);
      return {
        hidden: box.scrollHeight - box.clientHeight,
        buttons: buttons.length,
        whole: buttons.filter((b) => b.getBoundingClientRect().bottom <= edge + 0.5).length,
        lowest: Math.min(...buttons.map((b) => b.getBoundingClientRect().height)),
        top: sheet.getBoundingClientRect().top,
      };
    });

for (const lang of LANGS) {
  for (const height of [640, 800]) {
    test(`all eight tools stand in the panel at 360x${height} (${lang})`, async ({ page, samples }) => {
      await open(page, lang, samples, height);
      await press(page, /^(Tools|أدوات)$/);
      const panel = await measure(page);
      expect(panel).toMatchObject({ hidden: 0, buttons: 8, whole: 8 });
      expect(panel.lowest).toBeGreaterThanOrEqual(48);
      expect(panel.top).toBeGreaterThanOrEqual(24);
      await expect(page.getByTestId('more-below')).toHaveCount(0);
    });
  }

  for (const scale of [1, 1.5, 2]) {
    test(`"More" is seen to go on until its end is reached, letters ${scale} times (${lang})`, async ({
      page,
      samples,
    }) => {
      await open(page, lang, samples, 640, scale);
      await press(page, /^(More|المزيد)$/);
      const mark = page.getByTestId('more-below');
      const { hidden } = await measure(page);
      await expect(mark).toHaveCount(hidden > 0 ? 1 : 0);
      if (scale > 1) expect(hidden).toBeGreaterThan(0);
      await page
        .getByRole('dialog')
        .last()
        .evaluate((sheet) => sheet.querySelector('[role="group"][tabindex="0"]')!.scrollTo(0, 100_000));
      await expect(mark).toHaveCount(0);
    });
  }
}
