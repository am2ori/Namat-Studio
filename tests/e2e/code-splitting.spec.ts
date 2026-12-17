import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('heavy code is downloaded only when it is needed', async ({ page }) => {
  const loaded: string[] = [];
  page.on('request', (r) => {
    const m = /\/assets\/([\w-]+?)-[\w-]{8}\.js$/.exec(new URL(r.url()).pathname);
    if (m) loaded.push(m[1]);
  });
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));

  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(3));
  await page.waitForTimeout(500);

  // Viewing a file needs PDF.js, but neither the editor library nor any dialog.
  expect(loaded).toContain('vendor-pdfjs');
  expect(loaded).not.toContain('vendor-pdflib');
  expect(loaded).not.toContain('SignatureModal');
  expect(loaded).not.toContain('PageOrganizerView');

  // Editing a page loads pdf-lib on demand, and the edit still works.
  await page.locator('aside button[title="تدوير"]').first().click();
  await expect.poll(() => loaded.includes('vendor-pdflib')).toBe(true);
  await expect(page.getByText('1 / 3').first()).toBeVisible();

  // Opening the page organizer downloads that screen, and it works.
  await page.getByRole('button', { name: 'الصفحات', exact: true }).first().click();
  await expect.poll(() => loaded.includes('PageOrganizerView')).toBe(true);
  await expect(page.getByText(/طاولة ترتيب وإدارة الصفحات/)).toBeVisible();
  expect(problems).toEqual([]);
});
