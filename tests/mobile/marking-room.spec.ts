/**
 * While marking, at least half of what is under the head stays page: where the tools' rows would take more, each is one
 * row that is pushed sideways and points to what is further on.
 */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, start, test } from './helpers';

const room = (page: Page) =>
  page.evaluate(() => {
    const head = document.querySelector('[data-bar-column] header')!.getBoundingClientRect();
    const page = document.querySelector('[data-testid="reading-area"]')!.getBoundingClientRect();
    return page.height / (innerHeight - head.bottom);
  });

for (const lang of LANGS) {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 320, height: 640 },
    { width: 360, height: 640 },
  ]) {
    for (const [ar, en] of [
      ['تعليق', 'Comment'],
      ['توقيع وتعبئة', 'Fill & sign'],
    ]) {
      test(`${en} leaves half to the page, largest letters, ${viewport.width}x${viewport.height} (${lang})`, async ({
        page,
        samples,
      }) => {
        await page.setViewportSize(viewport);
        await start(page, lang, 2);
        await openSample(page, lang, samples);
        await drawn(page);
        await page.getByRole('button', { name: lang === 'ar' ? ar : en, exact: true }).click();
        const tools = page.getByRole('toolbar', { name: lang === 'ar' ? 'أدوات التعديل' : 'Editing tools' });
        await expect(tools).toBeVisible();
        await expect.poll(() => room(page)).toBeGreaterThanOrEqual(0.5);
        // There is more, and it says so; at the other end it points back.
        const row = page.locator('[data-pushed-sideways]', { has: tools });
        await expect(row.locator('..').getByTestId('more-after')).toBeVisible();
        const last = tools.getByRole('button').last();
        await last.scrollIntoViewIfNeeded();
        await expect(row.locator('..').getByTestId('more-before')).toBeVisible();
        await expect(row.locator('..').getByTestId('more-after')).toHaveCount(0);
        const box = (await last.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      });
    }
  }

  test(`with normal letters the tools stay in rows (${lang})`, async ({ page, samples }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await start(page, lang);
    await openSample(page, lang, samples);
    await page.getByRole('button', { name: lang === 'ar' ? 'تعليق' : 'Comment', exact: true }).click();
    await expect.poll(() => room(page)).toBeGreaterThanOrEqual(0.5);
    await expect(page.locator('[data-pushed-sideways]')).toHaveCount(0);
  });
}

for (const lang of LANGS) {
  test(`chosen pages can be pressed and deleted with the largest letters on 320x568 (${lang})`, async ({
    page,
    samples,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await start(page, lang, 2);
    await openSample(page, lang, samples);
    await page.getByRole('button', { name: lang === 'ar' ? 'الصفحات' : 'Pages', exact: true }).click();
    const cards = page.locator('[data-page-card]');
    await cards.first().waitFor(); // the screen's code arrives on its own
    const count = await cards.count();
    const pageRoom = () =>
      page.evaluate(() => {
        const list = document.querySelector('[data-page-card]')!.closest('main')!.getBoundingClientRect();
        const head = list.top;
        return list.height / (innerHeight - head);
      });
    await expect.poll(pageRoom).toBeGreaterThanOrEqual(0.5);
    await page.getByRole('button', { name: /^(Select pages|تحديد الصفحات)$/ }).click();
    await expect.poll(pageRoom).toBeGreaterThanOrEqual(0.5);
    await cards.first().getByRole('button').click();
    await page.getByRole('button', { name: /^(Delete|حذف)$/ }).click();
    await expect(cards).toHaveCount(count - 1);
  });
}
