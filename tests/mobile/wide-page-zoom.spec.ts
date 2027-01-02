/**
 * With a page much wider than the others: nothing can be pushed sideways after "Fit width", and that page can be
 * enlarged as far as when it is the only one.
 */
import type { Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, openFiles, start, test } from './helpers';

async function documentWith(wide: [number, number], count = 8) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= count; i++) {
    const page = doc.addPage(i === (count === 3 ? 2 : 3) ? wide : [595, 842]);
    page.drawText(`Page ${i}`, { x: 60, y: 300, size: 24, font });
  }
  return Buffer.from(await doc.save());
}

const area = (page: Page) => page.getByTestId('reading-area');
const sideways = (page: Page) => area(page).evaluate((el) => el.scrollWidth - el.clientWidth);
const width = (page: Page, n: number) =>
  page
    .locator(`[data-page-number="${n}"]`)
    .first()
    .evaluate((el) => el.getBoundingClientRect().width);
const wheel = (page: Page, deltaY: number) =>
  page.evaluate(
    (d) => window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: d, cancelable: true })),
    deltaY
  );
const more = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
};

test('after "fit width" a page out of sight does not leave room to the side', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'slides.pdf', bytes: await documentWith([1684, 595]) }]);
  await drawn(page);
  await expect.poll(() => sideways(page)).toBe(0);
  const fitted = await width(page, 1);
  // Page 2 in sight, then on to pages 4 and 5, enlarged to twice.
  await area(page).evaluate((el) => el.scrollTo(0, 500));
  await drawn(page, 2);
  for (let i = 0; i < 6; i++) await wheel(page, -200);
  await expect.poll(() => width(page, 1)).toBeGreaterThan(fitted * 1.8);
  await area(page).evaluate((el) => {
    const four = el.querySelector('[data-page-number="5"]')!;
    el.scrollTop += four.getBoundingClientRect().top - el.getBoundingClientRect().top;
  });
  await drawn(page, 5);
  await more(page, 'Fit width');
  await expect.poll(() => width(page, 1)).toBeCloseTo(fitted, 0);
  await expect.poll(() => sideways(page)).toBe(0);
});

test('a wide page is enlarged as far as when it is alone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await start(page, 'en');
  const bytes = await documentWith([2384, 1684], 3);
  await openFiles(page, 'en', [{ name: 'plan.pdf', bytes }]);
  await drawn(page);
  await area(page).evaluate((el) => {
    const plan = el.querySelector('[data-page-number="2"]')!;
    el.scrollTop += plan.getBoundingClientRect().top - el.getBoundingClientRect().top;
  });
  for (let i = 0; i < 60; i++) await wheel(page, -200);
  await expect.poll(() => width(page, 2)).toBeGreaterThan(2384 * 2.6 - 10);
  expect(await width(page, 1)).toBeGreaterThan(2384 * 2.6 - 10); // the others are drawn to the same width
  // What is drawn there: only pages in sight, none larger than the limit of a canvas.
  await drawn(page, 2);
  const canvases = () =>
    area(page).evaluate((el) =>
      [...el.querySelectorAll('canvas')].map((c) => c.width * c.height).filter((pixels) => pixels > 0)
    );
  await expect.poll(async () => (await canvases()).length).toBeLessThanOrEqual(3);
  const held = await canvases();
  expect(Math.max(...held)).toBeLessThanOrEqual(16.8e6);

  // "Page by page" has the usual end, and the same for the wide page.
  await more(page, 'Page by page');
  await page.keyboard.press('Escape');
  const shown = area(page).locator('[data-page-number]');
  await expect(shown).toHaveCount(1);
  await expect
    .poll(() =>
      shown.evaluate((el) => {
        const points = el.getAttribute('data-page-number') === '2' ? 2384 : 595;
        return el.getBoundingClientRect().width / points;
      })
    )
    .toBeLessThanOrEqual(2.61);
});
