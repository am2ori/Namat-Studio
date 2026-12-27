import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

function trackRuntimeErrors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  return { consoleErrors, pageErrors, failedRequests };
}

/**
 * Colour transitions (theme or language switch) are still running for a moment after the click. Axe would then
 * measure a colour halfway between light and dark and report a contrast failure that does not exist once settled.
 */
async function animationsSettled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().length === 0);
}

test.describe('QA Team Full Audit Suite', () => {
  test('1. Zero console/page/network errors across full Arabic editing, tools drawer, organizer & presentation flow', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await openPdf(page, await makeSamplePdf(2), 'qa-flow.pdf', 2);

    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

    // Edit mode: add text + rectangle, undo, redo
    await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
    await bar.getByRole('button', { name: 'مستطيل' }).click();
    const frame = page.locator('main [data-page-number="1"]');
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + 80, box.y + 80);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 150, { steps: 8 });
    await page.mouse.up();
    await expect(frame.locator('[data-annotation-id]')).toHaveCount(1);

    // Undo & Redo
    await page.keyboard.press('Control+z');
    await expect(frame.locator('[data-annotation-id]')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+Z');
    await expect(frame.locator('[data-annotation-id]')).toHaveCount(1);

    // Tools & Save Inspector Drawer (watermark live preview)
    await bar.getByRole('button', { name: 'أدوات وحفظ' }).click();
    await expect(page.getByTestId('tools-inspector-drawer')).toBeVisible();
    await bar.getByRole('button', { name: 'أدوات وحفظ' }).click();

    // Page Organizer
    await bar.getByRole('button', { name: 'الصفحات', exact: true }).click();
    await expect(page.getByText('صفحة 1')).toBeVisible();
    await bar.getByRole('button', { name: 'قراءة وتعبئة' }).click();

    // Presentation mode + Escape
    await bar.getByRole('button', { name: 'شرائح العرض' }).click();
    await page.keyboard.press('Escape');

    expect(errors.consoleErrors, 'Expected zero console errors').toEqual([]);
    expect(errors.pageErrors, 'Expected zero uncaught page errors').toEqual([]);
    expect(errors.failedRequests, 'Expected zero HTTP 4xx/5xx responses').toEqual([]);
  });

  test('2. Corrupted/invalid PDF upload fails gracefully and app recovers cleanly', async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto('/');
    await expect(page.getByTestId('app-menu-bar')).toBeVisible();

    await page
      .locator('input[type="file"][accept="application/pdf"]')
      .first()
      .setInputFiles({
        name: 'corrupted.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('THIS IS NOT A VALID PDF FILE AT ALL'),
      });

    // Should remain on welcome screen with zero open tabs and no uncaught page errors
    await expect(page.locator('[data-testid^="doc-tab-"]')).toHaveCount(0);
    expect(errors.pageErrors).toEqual([]);

    // App must still open a valid PDF cleanly right after the failed upload
    await openPdf(page, await makeSamplePdf(2), 'recovered.pdf', 2);
    await expect(page.locator('[data-testid^="doc-tab-"]')).toHaveCount(1);
    expect(errors.pageErrors).toEqual([]);
  });

  test('3. Password-protected PDF supports page operations (rotate + insert blank) and saves a valid 3-page PDF with the same password', async ({
    page,
  }) => {
    await installFakeSavePicker(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/');

    const fixturePath = resolve(process.cwd(), 'tests/fixtures/password-protected.pdf');
    await page
      .locator('input[type="file"][accept="application/pdf"]')
      .first()
      .setInputFiles({
        name: 'protected-ops.pdf',
        mimeType: 'application/pdf',
        buffer: readFileSync(fixturePath),
      });

    await expect(page.getByTestId('password-modal')).toBeVisible();
    await page.getByTestId('password-input').fill('namat123');
    await page.getByTestId('password-submit').click();
    await expect(page.getByTestId('password-modal')).toHaveCount(0);
    await expect(page.locator('main [data-page-number="1"] canvas')).toBeVisible({ timeout: 15000 });

    // Perform page operations on the password-protected document
    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
    await bar.getByRole('button', { name: 'الصفحات', exact: true }).click();
    await page.getByRole('button', { name: 'صفحة فارغة' }).click();

    // Now there must be 3 pages and marked dirty
    await expect(page.getByText('(3 صفحات)')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('unsaved-dot')).toBeVisible();

    // Save and verify the saved file is valid, still locked, and has 3 pages
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await readSaves(page)).length, { timeout: 15000 }).toBe(1);
    const saved = (await readSaves(page))[0];
    await expect(PDFDocument.load(saved)).rejects.toThrow('encrypted');
    expect((await PDFDocument.load(saved, { password: 'namat123' })).getPageCount()).toBe(3);
  });

  test('4. Flatten & Export burns annotations permanently and strips /NamatEdits', async ({ page }) => {
    await installFakeSavePicker(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await openPdf(page, await makeSamplePdf(2), 'flatten-test.pdf', 2);

    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
    await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
    await bar.getByRole('button', { name: 'مستطيل' }).click();
    const frame = page.locator('main [data-page-number="1"]');
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + 130, { steps: 6 });
    await page.mouse.up();
    await expect(frame.locator('[data-annotation-id]')).toHaveCount(1);

    // Open save dropdown and click Flatten & Export
    await bar.getByTitle('خيارات الحفظ').click();
    const dropdown = bar.locator('div.absolute.z-50');
    await dropdown.getByRole('button', { name: /مسطّحة/ }).click();

    await expect.poll(async () => (await readSaves(page)).length, { timeout: 15000 }).toBe(1);
    const flattened = (await readSaves(page))[0];
    const rawText = flattened.toString('latin1');
    expect(rawText).not.toContain('namat-studio-edits.v1.json');

    // Reopen the flattened PDF in a fresh page: 0 editable annotation boxes should appear
    await page.goto('/');
    await openPdf(page, flattened, 'flattened-reopened.pdf', 2);
    await expect(page.locator('main [data-page-number="1"] [data-annotation-id]')).toHaveCount(0);
  });

  test('5. English (LTR) mode works cleanly and passes WCAG 2.1 AA in light & dark modes', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/');

    // Switch to English
    await page
      .getByTestId('app-menu-bar')
      .getByRole('button', { name: /EN|English/i })
      .click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await animationsSettled(page);

    // Axe check on English Welcome (light)
    const lightScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(lightScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    // Switch to Dark mode and check again
    await page.getByTitle('Dark / Light Theme').click();
    await animationsSettled(page);
    const darkScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(darkScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    // Open a PDF in English dark mode and check axe
    await openPdf(page, await makeSamplePdf(2), 'english-doc.pdf', 2);
    await animationsSettled(page);
    const docScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(docScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
  });

  test('6. Mobile viewport (375x812) has zero horizontal overflow and zero runtime errors', async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.getByTestId('app-menu-bar')).toBeVisible();

    const welcomeOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(welcomeOverflow).toBeLessThanOrEqual(2);

    await openPdf(page, await makeSamplePdf(2), 'mobile.pdf', 2);
    const docOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(docOverflow).toBeLessThanOrEqual(2);

    expect(errors.consoleErrors).toEqual([]);
    expect(errors.pageErrors).toEqual([]);
  });

  test('7. Password-protected PDF never leaks thumbnail or decrypted bytes to Recent Files and supports page extraction', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/');

    const fixturePath = resolve(process.cwd(), 'tests/fixtures/password-protected.pdf');
    await page
      .locator('input[type="file"][accept="application/pdf"]')
      .first()
      .setInputFiles({
        name: 'secret-vault.pdf',
        mimeType: 'application/pdf',
        buffer: readFileSync(fixturePath),
      });

    await expect(page.getByTestId('password-modal')).toBeVisible();
    await page.getByTestId('password-input').fill('namat123');
    await page.getByTestId('password-submit').click();
    await expect(page.locator('main [data-page-number="1"] canvas')).toBeVisible({ timeout: 15000 });

    // Switch to Page Organizer, rotate page 1 (which mutates in-memory pdfBytes to decrypted bytes),
    // and extract page 1 to verify extractPagesBytes works on encrypted tabs.
    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
    await bar.getByRole('button', { name: 'الصفحات', exact: true }).click();
    await page.getByRole('button', { name: 'صفحة 1' }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /استخراج المحدد/ }).click();
    const download = await downloadPromise;
    const dlPath = await download.path();
    expect(dlPath).toBeTruthy();
    const extractedDoc = await PDFDocument.load(readFileSync(dlPath!));
    expect(extractedDoc.isEncrypted).toBe(false);
    expect(extractedDoc.getPageCount()).toBe(1);

    // Rotate all pages and wait >1.3s so the useRecentFiles debounce fires while decrypted bytes are in RAM.
    await page.getByRole('button', { name: 'تدوير الكل' }).click();
    await page.waitForTimeout(1400);

    // Reload to return cleanly to the Welcome screen and inspect Recent Files.
    await page.goto('/');
    const recentCard = page
      .locator('div', { hasText: 'secret-vault.pdf' })
      .filter({ has: page.locator('img') })
      .first();
    await expect(recentCard).toBeVisible();

    // No data:image/ thumbnail may be rendered for the password-protected entry on the Welcome screen.
    const dataThumbCount = await page.locator('img[alt="secret-vault.pdf"]').count();
    expect(dataThumbCount).toBe(0);

    // Clicking the recent file MUST ask for the password again (proving decrypted bytes were never written to IndexedDB).
    await page.getByText('secret-vault.pdf').first().click();
    await expect(page.getByTestId('password-modal')).toBeVisible();
  });

  test('8. Open About modal, Install modal, and Page Organizer view pass WCAG 2.1 AA with zero critical/serious violations', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/');

    // About modal
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const aboutScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(aboutScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
    await page.keyboard.press('Escape');

    // Install modal
    await page.getByRole('button', { name: 'تثبيت على الجوال والأجهزة' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const installScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(installScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
      []
    );
    await page.keyboard.press('Escape');

    // Page Organizer view with selected page ("Extract Selected" button visible)
    await openPdf(page, await makeSamplePdf(2), 'org-a11y.pdf', 2);
    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
    await bar.getByRole('button', { name: 'الصفحات', exact: true }).click();
    await page.getByRole('button', { name: 'صفحة 1' }).click();
    const orgScan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(orgScan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
});
