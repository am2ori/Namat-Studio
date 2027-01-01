/** Back in a document after another: the same lines are on the screen, not the top of their page. */
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { drawn, expect, openFiles, start, test } from './helpers';

const file = (name: string) => ({
  name: `${name}.pdf`,
  bytes: fs.readFileSync(`mobile/store-pictures/documents/en/${name}.pdf`),
});

const area = (page: Page) => page.getByTestId('reading-area');
const at = (page: Page) => area(page).evaluate((el) => [Math.round(el.scrollTop), Math.round(el.scrollLeft)]);

async function show(page: Page, name: string) {
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await drawn(page).catch(() => {});
}

for (const mode of ['Continuous', 'Page by page'] as const) {
  test(`the same lines after another document, ${mode}, enlarged too`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await start(page, 'en');
    await openFiles(page, 'en', [file('garden-report')]);
    await drawn(page);
    await openFiles(page, 'en', [file('booking')]);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('booking');
    await show(page, 'garden-report');
    if (mode === 'Page by page') {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: mode, exact: true }).click();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    // Page by page a page that fits the width is all in sight: only an enlarged one has a place within it.
    const cases = [
      [0, 150, 0],
      [-400, 250, 120],
    ];
    for (const [zoom, down, across] of mode === 'Continuous' ? cases : cases.slice(1)) {
      // One step of the wheel adds at most a quarter to the zoom.
      for (let step = 0; step < (zoom ? 3 : 0); step++) {
        await page.evaluate(
          (deltaY) =>
            window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY, cancelable: true })),
          zoom
        );
        await expect
          .poll(() => area(page).evaluate((el) => el.scrollWidth - el.clientWidth))
          .toBeGreaterThan(50);
      }
      await area(page).evaluate((el, [y, x]) => el.scrollTo(x, y), [down, across]);
      // The place is noticed at the scroll, which comes with the next frame.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const read = await at(page);
      expect(read[0]).toBeGreaterThan(100);
      await show(page, 'booking');
      await show(page, 'garden-report');
      await expect
        .poll(async () => {
          const now = await at(page);
          return Math.max(Math.abs(now[0] - read[0]), Math.abs(now[1] - read[1]));
        }, JSON.stringify(read))
        .toBeLessThanOrEqual(2);
    }
  });
}
