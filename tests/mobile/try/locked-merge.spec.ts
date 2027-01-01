/** What is said when pages of protected and signed files come together. */
import { documentWith } from '../../shared/textMarks';
import { locked, signed } from '../../shared/mergeInputs';
import { drawn, expect, phoneOf, start, test } from '../helpers';

test('a file with a password added to one without: that the result has none is said', async ({ page }) => {
  await start(page, 'en', 1, { waiting: [{ name: 'open.pdf', bytes: await documentWith([]) }] });
  await drawn(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  phoneOf(page).next = [{ name: 'secret.pdf', bytes: await locked('seed', 300) }];
  await page.getByRole('button', { name: 'Merge a file' }).click();
  await page.locator('input[type=password]').fill('seed');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toast')).toContainText(/password/i);
});

test('a signed file added to one with a password: the word about its signature stays', async ({ page }) => {
  await start(page, 'en', 1, { waiting: [{ name: 'secret.pdf', bytes: await locked('seed', 300) }] });
  await page.locator('input[type=password]').fill('seed');
  await page.keyboard.press('Enter');
  await drawn(page);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  phoneOf(page).next = [{ name: 'signed.pdf', bytes: await signed(320) }];
  await page.getByRole('button', { name: 'Merge a file' }).click();
  await expect(page.getByRole('button', { name: 'Page 2', exact: true })).toBeVisible();
  // Long enough to be read, not only to have been there.
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('toast')).toContainText(/signature/i, { timeout: 100 });
});
