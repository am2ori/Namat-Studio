import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test.describe('Keyboard scrolling & document tools', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('arrow down and space scroll the page area, shift+space goes back', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(6), 'six.pdf', 6);
    const top = () => page.locator('main').evaluate((el) => el.scrollTop);
    const before = await top();
    await page.keyboard.press('ArrowDown');
    await expect.poll(top).toBeGreaterThan(before);
    const afterArrow = await top();
    await page.keyboard.press('Space');
    await expect.poll(top).toBeGreaterThan(afterArrow + 200);
    const afterSpace = await top();
    await page.keyboard.press('Shift+Space');
    await expect.poll(top).toBeLessThan(afterSpace);
  });

  test('tools drawer offers page-range extraction and a protected save', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(6), 'six.pdf', 6);
    await page
      .getByRole('button', { name: /أدوات وحفظ|Tools/ })
      .first()
      .click();
    const card = page.getByTestId('document-tools-card');
    await expect(card).toBeVisible();
    const extractBtn = card.getByRole('button', { name: 'استخراج' });
    await expect(extractBtn).toBeDisabled();
    await card.getByLabel('نطاق الصفحات').fill('2-3');
    await expect(extractBtn).toBeEnabled();
    const saveBtn = card.getByRole('button', { name: 'حفظ محمي' });
    await expect(saveBtn).toBeDisabled();
    await card.getByLabel('كلمة السر').fill('abcd');
    await expect(saveBtn).toBeEnabled();
  });
});
