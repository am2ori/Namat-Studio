import { expect, test } from '@playwright/test';
import { makeSamplePdf } from './helpers';

test('a text box is chosen by keyboard, moved with the arrows and taken away', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(1),
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
  await page
    .getByRole('button', { name: /Edit & Sign/ })
    .last()
    .click();
  await page.getByRole('button', { name: /Add Text/ }).click();
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  await page.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height / 3);
  await page.locator('[data-annotation-id] textarea').fill('Seen today');
  await page.mouse.click(sheet.x + 10, sheet.y + sheet.height - 10);

  const mark = page.getByRole('button', { name: 'Text, page 1: Seen today', exact: true });
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await expect(mark).toBeFocused();
  const box = () => page.locator('[data-annotation-id]').boundingBox();
  const before = (await box())!;
  await page.keyboard.press('Shift+ArrowRight');
  expect((await box())!.x).toBeGreaterThan(before.x + 5);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-annotation-id]')).toHaveCount(0);
});
