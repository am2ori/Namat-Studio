import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('switching back to a tab restores the page you left it on', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(4), 'first.pdf', 4);

  const pageBox = page.locator('footer input[inputmode="numeric"]');
  await pageBox.fill('3');
  await pageBox.press('Enter');
  await expect(pageBox).toHaveValue('3');

  // Open a second document in another tab
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'second.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(2),
  });
  await expect(page.getByText('1 / 2').first()).toBeVisible();

  // Switch back to the first tab and verify it restores page 3
  await page.getByText('first.pdf').first().click();
  await expect(pageBox).toHaveValue('3');
});

test('adding a blank page at the end opens that new page', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);

  // Switch to the Pages tab and add a blank page at the end
  await page.getByRole('button', { name: 'الصفحات' }).first().click();
  await page.getByRole('button', { name: /إضافة صفحة بيضاء/ }).click();

  // Return to Read mode and verify the active page is now page 3 of 3
  await page.getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.locator('footer input[inputmode="numeric"]')).toHaveValue('3');
  await expect(page.locator('footer')).toContainText('3');
});
