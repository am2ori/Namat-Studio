/**
 * In every bar of words under icons, no two words touch and none leaves the screen or its button: in both languages, on
 * the narrow phones, with normal and with the largest letters.
 */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, start, test, type Lang } from './helpers';

const faults = (page: Page) =>
  page.evaluate(() => {
    const words = [...document.querySelectorAll<HTMLElement>('[data-tile-label]')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]'))
      .map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return {
          text: el.textContent!,
          // Further on in a row that is pushed sideways is not off the screen.
          pushed: Boolean(el.closest('[data-pushed-sideways]')),
          box: range.getBoundingClientRect(),
          button: el.closest('button')!.getBoundingClientRect(),
        };
      });
    const found: string[] = [];
    words.forEach((a, i) => {
      const { box, button, pushed } = a;
      if ((!pushed && (box.left < 0 || box.right > innerWidth)) || box.top < 0 || box.bottom > innerHeight)
        found.push(`leaves the screen: ${a.text}`);
      if (box.left < button.left - 0.5 || box.right > button.right + 0.5)
        found.push(`leaves its button: ${a.text}`);
      for (const b of words.slice(i + 1)) {
        const apart = Math.max(
          b.box.left - box.right,
          box.left - b.box.right,
          b.box.top - box.bottom,
          box.top - b.box.bottom
        );
        if (apart < 1) found.push(`touch: ${a.text} | ${b.text}`);
      }
    });
    return { count: words.length, found };
  });

async function check(page: Page, bar: string, least: number) {
  await expect.poll(async () => (await faults(page)).count, bar).toBeGreaterThanOrEqual(least);
  expect((await faults(page)).found, bar).toEqual([]);
}

const press = (page: Page, lang: Lang, ar: string, en: string) =>
  page.getByRole('button', { name: lang === 'ar' ? ar : en, exact: true }).click();

for (const lang of LANGS) {
  for (const width of [320, 360, 412]) {
    for (const [size, scale] of [
      ['normal', 1],
      ['the largest', 2],
    ] as const) {
      test(`the words of every bar keep apart, ${width} wide, ${size} letters (${lang})`, async ({
        page,
        samples,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await start(page, lang, scale);
        await openSample(page, lang, samples);
        await drawn(page);
        await check(page, 'reading', 3);

        // Text chosen on the page, once its layer of text is there.
        // (An Arabic layer has a span for each letter.)
        const layer = page.locator('[data-page-number="1"] .textLayer').first();
        await expect(layer.locator('span').nth(5)).toBeAttached();
        await layer.evaluate((el) => getSelection()!.selectAllChildren(el));
        const chosen = page.getByRole('toolbar', {
          name: lang === 'ar' ? 'خيارات النص المحدد' : 'Options of the selected text',
        });
        await expect(chosen.getByRole('button')).toHaveCount(4);
        await check(page, 'selected text', 4);
        await page.evaluate(() => getSelection()!.removeAllRanges());
        await expect(chosen).toHaveCount(0);

        await press(page, lang, 'تعليق', 'Comment');
        await check(page, 'comment tools', 6);
        await press(page, lang, 'تم', 'Done');
        await press(page, lang, 'توقيع وتعبئة', 'Fill & sign');
        await check(page, 'fill tools', 6);
        // A mark that is added is the chosen one, with its bar.
        await press(page, lang, 'علامة صح', 'Check mark');
        await expect(
          page.getByRole('toolbar', {
            name: lang === 'ar' ? 'خيارات العنصر المحدد' : 'Options of the chosen item',
          })
        ).toBeVisible();
        await check(page, 'chosen mark', 3);
        await press(page, lang, 'تم', 'Done');

        await press(page, lang, 'الصفحات', 'Pages');
        await check(page, 'pages', 3);
        await page.getByRole('button', { name: /^(Select pages|تحديد الصفحات)$/ }).click();
        await check(page, 'chosen pages', 6);
      });
    }
  }
}
