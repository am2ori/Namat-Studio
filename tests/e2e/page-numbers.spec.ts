import { expect, test } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// Page numbers speak the language of the interface when they are switched on; any of the three can be chosen.
for (const [lang, tab, title, own] of [
  ['ar', 'أدوات وحفظ', 'ترقيم الصفحات التلقائي', 'صفحة 1 من 3'],
  ['en', 'Tools & Export', 'Automatic Page Numbering', 'Page 1 of 3'],
] as const) {
  test(`page numbers in the words of the interface, or as chosen (${lang})`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('namat_lang', l), lang);
    await openPdf(page, await makeSamplePdf(3));
    await page.getByRole('button', { name: tab }).first().click();
    const first = page.locator('[data-page-number="1"] bdi'); // the number on the page itself
    const on = page.getByRole('checkbox', { name: title });
    await on.check();
    await expect(first).toHaveText(own);
    for (const [name, text] of [
      ['صفحة 1 من 5', 'صفحة 1 من 3'],
      ['Page 1 of 5', 'Page 1 of 3'],
      ['1 / 5', '1 / 3'],
    ]) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(first).toHaveText(text);
      await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    }
    await on.uncheck();
    await expect(first).toHaveCount(0);
  });
}
