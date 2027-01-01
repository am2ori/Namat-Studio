/** "Fit width" after pinching a little keeps what stands at the upper edge; at the start of the document that is 0. */
import type { Page } from '@playwright/test';
import { drawn, expect, inArea, LANGS, openSample, start, test, touch } from './helpers';

const top = (page: Page) => page.getByTestId('reading-area').evaluate((el) => el.scrollTop);
const wide = (page: Page) =>
  page
    .locator('[data-page-number="1"]')
    .first()
    .evaluate((el) => el.getBoundingClientRect().width);

for (const lang of LANGS) {
  test(`fit width after pinching out stays at the top (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    const fitted = await wide(page);
    const fingers = await touch(page);
    const a = await inArea(page, 0.5, 0.3);
    const b = await inArea(page, 0.5, 0.75);
    await fingers.send('touchStart', [
      { ...a, id: 1 },
      { ...b, id: 2 },
    ]);
    for (let i = 1; i <= 6; i++)
      await fingers.send('touchMove', [
        { x: a.x, y: a.y + i * 8, id: 1 },
        { x: b.x, y: b.y - i * 8, id: 2 },
      ]);
    await fingers.send('touchEnd', []);
    await expect.poll(() => wide(page)).toBeLessThan(fitted - 20);
    await expect.poll(() => top(page)).toBe(0);

    await page.getByRole('button', { name: /^(More|المزيد)$/ }).click();
    await page.getByRole('button', { name: /^(Fit width|ملاءمة العرض)$/ }).click();
    await expect.poll(() => wide(page)).toBe(fitted);
    // One more turn of the event loop than the pages need: a jump comes after they have their size.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await top(page)).toBe(0);
  });
}
