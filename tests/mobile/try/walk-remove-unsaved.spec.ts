// "Remove from the list" on a file that says "Unsaved changes" deletes the kept changes without a question.
import { readFileSync } from 'node:fs';
import { drawn, expect, openFiles, phoneOf, start, test } from '../helpers';

test('removing a file with unsaved changes from the recent list asks first', async ({ page }) => {
  await start(page, 'en');
  const form = { name: 'garden.pdf', bytes: readFileSync('tests/shared/theirs-a.pdf') };
  await openFiles(page, 'en', [form]);
  await drawn(page);
  await page.getByRole('button', { name: /^(Sign|Fill & sign)$/ }).click();
  await page.getByRole('button', { name: 'Check mark', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect.poll(() => phoneOf(page).drafts.size).toBe(1);
  // The app is ended by the system and started again: the list says the work is not saved.
  await phoneOf(page).newPage();
  await expect(page.getByText('Unsaved changes')).toBeVisible();

  await page.getByRole('button', { name: /^Options for garden/ }).click();
  await page.getByRole('button', { name: 'Remove from the list', exact: true }).click();

  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  expect(phoneOf(page).drafts.size).toBe(1);
});
