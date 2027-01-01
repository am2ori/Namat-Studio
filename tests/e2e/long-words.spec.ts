import { expect, test } from '@playwright/test';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';
import { blueReach } from '../shared/pageLook';

// Words drawn into room of a fixed size get smaller when they are long: nothing of them is cut off.

test('a long watermark is whole, on the page and in the file', async ({ page }) => {
  await installFakeSavePicker(page);
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
  const text = 'هذه النسخة للاطلاع داخل المكتب فقط ولا يجوز توزيعها أو نسخها';
  await page.getByRole('textbox', { name: /نص العلامة المائية/ }).fill(text);
  const mark = page.locator('[data-page-number="1"] span', { hasText: text });
  const { own, sheet } = await mark.evaluate((el) => ({
    own: el.getBoundingClientRect().toJSON(),
    sheet: el.closest('[data-page-number]')!.getBoundingClientRect().toJSON(),
  }));
  expect(own.left).toBeGreaterThanOrEqual(sheet.left);
  expect(own.right).toBeLessThanOrEqual(sheet.right);
  expect(own.top).toBeGreaterThanOrEqual(sheet.top);
  expect(own.bottom).toBeLessThanOrEqual(sheet.bottom);
  expect(own.width).toBeGreaterThan(sheet.width * 0.5);
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);

  // In the file the ink keeps off the edges too.
  const ink = await blueReach(page, (await readSaves(page))[0]);
  expect(ink.left).toBeGreaterThan(0);
  expect(ink.right).toBeLessThan(1);
  expect(ink.left).toBeCloseTo((own.left - sheet.left) / sheet.width, 1);
  expect(ink.right).toBeCloseTo((own.right - sheet.left) / sheet.width, 1);
});
