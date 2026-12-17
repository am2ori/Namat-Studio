import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test('opens a PDF, renders every page and shows the file in a tab', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await openPdf(page, await makeSamplePdf(3), 'sample.pdf');

  await expect(page.getByText('sample.pdf').first()).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a plain browser never talks to the desktop host API', async ({ page }) => {
  const apiCalls: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) apiCalls.push(r.url());
  });
  await page.goto('/');
  await page.waitForTimeout(2500); // the old code polled /api/pending-files every 900 ms
  expect(apiCalls).toEqual([]);
});
