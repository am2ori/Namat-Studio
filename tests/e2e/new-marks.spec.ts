import { expect, test } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('a new mark does not land on the middle of the one before', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await page
    .getByRole('button', { name: /Edit & Sign/ })
    .last()
    .click();
  const marks = page.locator('[data-annotation-id]');
  for (const [made, name] of ['Check mark', 'Cross mark', 'Check mark'].entries()) {
    await page.getByTitle(new RegExp(name, 'i')).first().click();
    await expect(marks).toHaveCount(made + 1);
    await page.waitForTimeout(500); // two presses of one button in a moment add one mark
  }
  await page
    .getByRole('button', { name: /^Stamp/ })
    .first()
    .click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /APPROVED/ })
    .click();
  await expect(marks).toHaveCount(4);
  // Middles, as parts of the page: no two within one hundredth of it.
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  const middles = await marks.evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })
  );
  for (const [i, one] of middles.entries()) {
    for (const other of middles.slice(i + 1)) {
      const apart = Math.max(
        Math.abs(one.x - other.x) / sheet.width,
        Math.abs(one.y - other.y) / sheet.height
      );
      expect(apart).toBeGreaterThan(0.01);
    }
  }
});
