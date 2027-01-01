/**
 * What a screen reader finds: the message that is seen is in the tree at its place, one live region carries it, and no
 * live region lies outside the window (Android leaves out what does).
 */
import type { Page } from '@playwright/test';
import { fullForm } from '../shared/forms';
import { drawn, expect, LANGS, openFiles, start, test } from './helpers';

const FOUND = { ar: /تم اكتشاف/, en: /Found \d+ form fields? to fill in/ };

/** Every live region and every text that only a screen reader gets, that does not lie wholly inside the window. */
const outside = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[role="status"], [role="alert"], [role="log"], [aria-live], .sr-only')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
      .map(
        ({ el, box }) => `${el.getAttribute('data-testid') ?? el.outerHTML.slice(0, 80)} ${box.x},${box.y}`
      )
  );

for (const lang of LANGS) {
  for (const viewport of [
    { width: 360, height: 640 },
    { width: 1280, height: 800 },
  ]) {
    test(`no live region lies outside the window, ${viewport.width} wide (${lang})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await start(page, lang);
      expect(await outside(page)).toEqual([]);
      await openFiles(page, lang, [{ name: 'form.pdf', bytes: await fullForm() }]);
      await drawn(page);
      expect(await outside(page)).toEqual([]);
      await page.getByRole('button', { name: /^(Search|بحث)$/ }).click();
      await page.getByRole('searchbox').or(page.getByRole('textbox')).first().fill('a');
      await expect(page.getByTestId('search-counter')).toBeVisible();
      expect(await outside(page)).toEqual([]);
      await page.getByRole('button', { name: /^(Tools|أدوات)$/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await outside(page)).toEqual([]);
    });
  }

  test(`the message that is seen is in the tree, and one live region carries it (${lang})`, async ({
    page,
  }) => {
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'form.pdf', bytes: await fullForm() }]);
    const toast = page.getByTestId('toast');
    await expect(toast).toContainText(FOUND[lang]);
    expect(await toast.evaluate((el) => el.closest('[aria-hidden="true"], [inert]') === null)).toBe(true);
    await expect(page.getByTestId('message-said')).toMatchAriaSnapshot(`- paragraph: ${FOUND[lang]}`);
    const carrying = page
      .locator('[role="status"], [role="alert"], [aria-live]')
      .filter({ hasText: FOUND[lang] });
    await expect(carrying).toHaveCount(1);
  });
}
