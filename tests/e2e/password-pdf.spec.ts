import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, readSaves } from './helpers';

const FIXTURE = path.resolve('tests/fixtures/password-protected.pdf');

test.describe('Phase 4.6 password-protected PDFs', () => {
  test('prompts for password, rejects wrong password, opens on right password, and saves unlocked copy', async ({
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

    // Save (Ctrl+S) produces a valid, unlocked PDF (loadable without password)
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await readSaves(page)).length).toBe(1);
    const savedBytes = Uint8Array.from((await readSaves(page))[0]);
    const reloaded = await PDFDocument.load(savedBytes);
    expect(reloaded.isEncrypted).toBe(false);
    expect(reloaded.getPageCount()).toBe(2);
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
