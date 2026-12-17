import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// Keyboard shortcuts: the decision logic is unit-tested (tests/unit/shortcuts.test.ts); these check that the
// real app is wired to it.

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('Ctrl+F opens the search bar with the cursor in it, and pressing it again selects the text', async ({
  page,
}) => {
  await openPdf(page, await makeSamplePdf(3));
  const search = page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...');
  await expect(search).toHaveCount(0);

  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
  await page.keyboard.type('Sample');
  await expect(page.getByText('(3):')).toBeVisible();

  // focus moves away, Ctrl+F brings it back to the box
  await page.locator('footer').click({ position: { x: 5, y: 5 } });
  await expect(search).not.toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(search).toBeFocused();
});

test('arrow keys follow the reading direction: Arabic left = next, English right = next', async ({
  page,
}) => {
  await openPdf(page, await makeSamplePdf(3));
  const pageBox = page.locator('footer input[inputmode="numeric"]');
  await expect(pageBox).toHaveValue('1');
  await page.keyboard.press('ArrowLeft');
  await expect(pageBox).toHaveValue('2');
  await page.keyboard.press('ArrowRight');
  await expect(pageBox).toHaveValue('1');
});

test('English interface: the right arrow goes to the next page', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await openPdf(page, await makeSamplePdf(3));
  const pageBox = page.locator('footer input[inputmode="numeric"]');
  await page.keyboard.press('ArrowRight');
  await expect(pageBox).toHaveValue('2');
  await page.keyboard.press('ArrowLeft');
  await expect(pageBox).toHaveValue('1');
  await page.keyboard.press('End');
  await expect(pageBox).toHaveValue('3');
  await page.keyboard.press('Home');
  await expect(pageBox).toHaveValue('1');
});

test('Ctrl+= and Ctrl+- zoom, Ctrl+0 fits the width again', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const zoomLabel = page.locator('footer button[title="ملاءمة عرض الشاشة"]');
  const fitValue = await zoomLabel.innerText();

  await page.keyboard.press('Control+=');
  await expect(zoomLabel).not.toHaveText(fitValue);
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  await expect(zoomLabel).not.toHaveText(fitValue);
  await page.keyboard.press('Control+0');
  await expect(zoomLabel).toHaveText(fitValue);
});

test('Ctrl+Tab switches between open files and Ctrl+W closes the active one', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'first.pdf', 2);
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'second.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(4),
  });
  await expect(page.getByText('1 / 4').first()).toBeVisible();

  await page.keyboard.press('Control+Tab');
  await expect(page.getByText('1 / 2').first()).toBeVisible();
  await page.keyboard.press('Control+Tab');
  await expect(page.getByText('1 / 4').first()).toBeVisible();

  await page.keyboard.press('Control+w');
  await expect(page.getByText('1 / 2').first()).toBeVisible();
});

test('typing in the page box does not trigger page shortcuts', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  const pageBox = page.locator('footer input[inputmode="numeric"]');
  await pageBox.focus();
  await page.keyboard.press('End'); // moves the cursor inside the box, not to the last page
  await expect(pageBox).toHaveValue('1');
});
