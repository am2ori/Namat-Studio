/** The app speaks the language the phone has for it, until the person chooses the other one in the settings. */
import type { Page } from '@playwright/test';
import { button, expect, test } from './helpers';
import { installNative } from './native-stand-in.mjs';

const says = async (page: Page, lang: 'ar' | 'en') => {
  await expect(
    page.getByRole('button', { name: lang === 'ar' ? 'فتح ملف' : 'Open a file', exact: true })
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
};
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('namat_lang'));

for (const [locale, own, other] of [
  ['ar-SA', 'ar', 'en'],
  ['en-US', 'en', 'ar'],
  ['fr-FR', 'en', 'ar'],
] as const)
  test.describe(locale, () => {
    test.use({ locale });
    test('starts in the language of the phone, and keeps a choice against it', async ({ page }) => {
      await installNative(page);
      await page.goto('/');
      await says(page, own);
      // Nothing is kept, so that the app follows when the phone's language is changed.
      expect(await kept(page)).toBeNull();

      const choose = async (from: 'ar' | 'en', to: 'ar' | 'en') => {
        await button(page, 'الإعدادات', 'Settings', from).click();
        await page.getByRole('button', { name: to === 'ar' ? 'العربية' : 'English', exact: true }).click();
        await page.keyboard.press('Escape');
        await says(page, to);
        await page.reload();
        await says(page, to);
      };
      await choose(own, other);
      expect(await kept(page)).toBe(other);
      await choose(other, own);
      expect(await kept(page)).toBeNull();
    });
  });
