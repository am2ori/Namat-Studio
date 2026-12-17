import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('bottom bar: page navigation, page box, zoom and sidebar toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(3));

  const pageBox = page.locator('footer input[inputmode="numeric"]');
  await expect(pageBox).toHaveValue('1');
  await expect(page.locator('footer')).toContainText('3');

  // buttons are disabled at the ends
  await expect(page.getByTitle('الصفحة الأولى')).toBeDisabled();
  await page.getByTitle('التالية', { exact: true }).click();
  await expect(pageBox).toHaveValue('2');

  // typing a page number and pressing Enter jumps there
  await pageBox.fill('3');
  await pageBox.press('Enter');
  await expect(pageBox).toHaveValue('3');
  await expect(page.getByTitle('الصفحة الأخيرة')).toBeDisabled();
  await page.getByTitle('الصفحة الأولى').click();
  await expect(pageBox).toHaveValue('1');

  // zoom: percentage changes, and "fit width" brings it back to the automatic value
  const zoomLabel = page.locator('footer button[title="ملاءمة عرض الشاشة"]');
  const fitValue = await zoomLabel.innerText();
  await page.getByTitle('Zoom In').click();
  await expect(zoomLabel).not.toHaveText(fitValue);
  await page.getByTitle('Zoom Out').click();
  await page.getByTitle('Zoom Out').click();
  await expect(zoomLabel).not.toHaveText(fitValue);
  await zoomLabel.click();
  await expect(zoomLabel).toHaveText(fitValue);

  // the pages sidebar can be hidden and shown again from the bar
  const sidebar = page.locator('aside');
  await expect(sidebar).toBeVisible();
  await page.locator('footer').getByRole('button', { name: 'الصفحات' }).click();
  await expect(sidebar).toHaveCount(0);
  await page.locator('footer').getByRole('button', { name: 'الصفحات' }).click();
  await expect(sidebar).toBeVisible();
});
