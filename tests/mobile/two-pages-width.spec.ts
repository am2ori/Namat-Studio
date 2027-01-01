/** "Two pages" with "fit width" fills the width on phones and tablets, as one page does. */
import { drawn, expect, LANGS, openSample, start, test } from './helpers';

for (const lang of LANGS) {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 1280 },
    { width: 1280, height: 800 },
  ]) {
    test(`two pages fill the width, ${viewport.width} wide (${lang})`, async ({ page, samples }) => {
      await page.setViewportSize(viewport);
      await start(page, lang);
      await openSample(page, lang, samples);
      await page.getByRole('button', { name: /^(More|المزيد)$/ }).click();
      await page.getByRole('button', { name: /^(Two pages|صفحتان)$/ }).click();
      await page.getByRole('button', { name: /^(Fit width|ملاءمة العرض)$/ }).click();
      await drawn(page, 2);
      // The room left beside the pair, and whether the two stand in one row.
      const pair = () =>
        page.getByTestId('reading-area').evaluate((area) => {
          const [a, b] = [1, 2].map((n) =>
            area.querySelector(`[data-page-number="${n}"]`)!.getBoundingClientRect()
          );
          const free = area.clientWidth - (Math.max(a.right, b.right) - Math.min(a.left, b.left));
          return { free: Math.round(free), row: Math.abs(a.top - b.top) < 1 };
        });
      // The padding at the sides, and at most a hundredth of the zoom for each page.
      await expect.poll(async () => (await pair()).free).toBeLessThanOrEqual(52 + 14);
      const { free, row } = await pair();
      expect(free).toBeGreaterThanOrEqual(0);
      expect(row).toBe(true);
    });
  }
}
