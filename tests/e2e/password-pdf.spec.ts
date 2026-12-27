import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, readSaves } from './helpers';

const FIXTURE = path.resolve('tests/fixtures/password-protected.pdf');

test.describe('Phase 4.6 password-protected PDFs', () => {
  test('prompts for password, rejects wrong password, opens on right password, and the saved file keeps it', async ({
    page,
  }) => {
    await installFakeSavePicker(page);
    await page.goto('/');

    const encrypted = fs.readFileSync(FIXTURE);
    await page.setInputFiles('input[type=file][accept="application/pdf"]', {
      name: 'protected.pdf',
      mimeType: 'application/pdf',
      buffer: encrypted,
    });

    const modal = page.getByTestId('password-modal');
    await expect(modal).toBeVisible();

    // Wrong password shows error and keeps modal open
    await page.getByTestId('password-input').fill('wrongpass');
    await page.getByTestId('password-submit').click();
    await expect(page.getByTestId('password-error')).toBeVisible();

    // Correct password unlocks and opens the 2-page PDF
    await page.getByTestId('password-input').fill('namat123');
    await page.getByTestId('password-submit').click();
    await expect(modal).toHaveCount(0);
    await expect(page.getByText('1 / 2').first()).toBeVisible();

    // The saved file asks for the same password, and gives the edits back once it has it
    await page.getByTitle('تعديل وتوقيع').click();
    await page.getByRole('button', { name: '✓', exact: true }).click();
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await readSaves(page)).length).toBe(1);
    const saved = (await readSaves(page))[0];
    await expect(PDFDocument.load(saved)).rejects.toThrow('encrypted');
    expect((await PDFDocument.load(saved, { password: 'namat123' })).getPageCount()).toBe(2);

    await page.goto('/');
    await page.setInputFiles('input[type=file][accept="application/pdf"]', {
      name: 'saved.pdf',
      mimeType: 'application/pdf',
      buffer: saved,
    });
    await page.getByTestId('password-input').fill('namat123');
    await page.getByTestId('password-submit').click();
    await expect(page.getByText('1 / 2').first()).toBeVisible();
    await page.getByTitle('تعديل وتوقيع').click();
    await expect(page.locator('main [data-page-number="1"] div.group.absolute')).toHaveCount(1);
    await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);
  });

  test('cancelling password modal leaves workspace on welcome screen without opening tab', async ({
    page,
  }) => {
    await page.goto('/');
    const encrypted = fs.readFileSync(FIXTURE);
    await page.setInputFiles('input[type=file][accept="application/pdf"]', {
      name: 'protected.pdf',
      mimeType: 'application/pdf',
      buffer: encrypted,
    });

    await expect(page.getByTestId('password-modal')).toBeVisible();
    await page.getByTestId('password-cancel').click();
    await expect(page.getByTestId('password-modal')).toHaveCount(0);
    await expect(page.locator('[data-testid^="doc-tab-"]')).toHaveCount(0);
  });
});
