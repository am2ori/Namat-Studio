/** Heads that are never cut, a search that ends when closed, names in the interface's language. */
import type { Page } from '@playwright/test';
import { checkScreen } from './check';
import { drawn, expect, LANGS, openSample, phoneOf, start, test } from './helpers';

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

/** The title of the head: all of it in its box, and what it shows. */
const title = (page: Page) =>
  page.locator('header h1:visible').evaluate((el) => ({
    whole: el.scrollWidth <= el.clientWidth,
    shown: el.textContent,
  }));

for (const lang of LANGS) {
  test(`no title of a head is cut with the largest letters on 320 (${lang})`, async ({ page, samples }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await start(page, lang, 2);
    await openSample(page, lang, samples);
    await press(page, /^(Comment|تعليق)$/);
    await expect.poll(async () => (await title(page)).whole).toBe(true);
    await expect(page.getByRole('heading', { level: 1, name: /^(Editing|تعديل)$/ })).toBeAttached();
    await press(page, /^(Done|تم)$/);
    await press(page, /^(Pages|الصفحات)$/);
    await expect.poll(async () => (await title(page)).whole).toBe(true);
    await press(page, /^(Select pages|تحديد الصفحات)$/);
    await page.locator('[data-page-card="1"] button').click();
    // The number at least, and the whole of it for a screen reader.
    await expect.poll(() => title(page)).toEqual({ whole: true, shown: '1' });
    await expect(page.getByRole('heading', { level: 1, name: /(Selected: 1|المحدد: 1)/ })).toBeAttached();
  });

  test(`a found word is not marked any more once the search is closed (${lang})`, async ({
    page,
    samples,
  }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    await press(page, /^(Search|بحث)$/);
    await page.getByRole('searchbox').fill(lang === 'ar' ? 'سلمى' : 'Nora');
    const marked = page.locator('[data-testid="reading-area"] mark');
    await expect(marked.first()).toBeAttached();
    await press(page, /^(Close search|إغلاق البحث)$/);
    await expect(marked).toHaveCount(0);
  });

  test(`the start screen with no file can be reached by keyboard with the largest letters (${lang})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await start(page, lang, 2);
    await checkScreen(page, 'files, empty');
  });

  test(`pages taken out get a name in the language of the interface (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await press(page, /^(Pages|الصفحات)$/);
    await press(page, /^(Select pages|تحديد الصفحات)$/);
    await page.locator('[data-page-card="1"] button').click();
    await press(page, /^(Extract|استخراج)/);
    await expect.poll(() => phoneOf(page).saved.length + phoneOf(page).shared.length).toBe(1);
    const { name } = [...phoneOf(page).saved, ...phoneOf(page).shared][0];
    expect(name).toMatch(lang === 'ar' ? /-مستخرج\.pdf$/ : /-extracted\.pdf$/);
  });
}
