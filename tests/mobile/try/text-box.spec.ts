/** Words typed on a page: another program can read them in the saved file. */
import type { Page } from '@playwright/test';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { pageOf, textOf } from './tools';

async function typeOnPage(page: Page, words: string) {
  await page.getByRole('button', { name: 'توقيع وتعبئة', exact: true }).click();
  await page.getByRole('button', { name: 'نص', exact: true }).first().click();
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  await page.touchscreen.tap(sheet.x + sheet.width * 0.5, sheet.y + sheet.height * 0.3);
  await page.getByRole('dialog').getByRole('textbox').fill(words);
  await page.getByRole('dialog').getByRole('button', { name: 'تم' }).click();
  await page.getByRole('button', { name: 'تم', exact: true }).click();
}
async function begin(page: Page, browser: Parameters<typeof pageOf>[0]) {
  await start(page, 'ar', 1, {
    waiting: [{ name: 'contract.pdf', bytes: await pageOf(browser, '<p>عقد</p>') }],
  });
  await drawn(page);
}

test('words typed on a page are text in the saved file', async ({ page, browser }) => {
  await begin(page, browser);
  await typeOnPage(page, 'Ref 45-B/2026');
  await page.getByRole('button', { name: /^حفظ/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  expect(textOf(phoneOf(page).saved[0].bytes)).toContain('45-B/2026');
});
