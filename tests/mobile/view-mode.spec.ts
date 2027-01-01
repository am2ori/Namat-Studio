/** Looking at the pages another way and back again does not move the reader to an earlier page. */
import type { Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, start, test } from '../helpers';

/** The page at the upper edge of the reading area. */
const first = (page: Page) =>
  page.locator('[data-testid="reading-area"] [data-page-number]').evaluateAll((pages) => {
    const top = pages[0].closest('[data-testid="reading-area"]')!.getBoundingClientRect().top + 8;
    return Number(
      pages.find((p) => p.getBoundingClientRect().bottom > top)?.getAttribute('data-page-number')
    );
  });

test('"Page by page" and back to "Continuous" stays at the page that was read', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 120; i++)
    doc.addPage([960, 540]).drawText(`Slide ${i}`, { x: 60, y: 420, size: 60, font });
  await start(page, 'en', 1, { waiting: [{ name: 'slides.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const look = async (name: string) => {
    await button('More').click();
    await button(name).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(1000);
  };
  await page.getByTestId('reading-area').evaluate((e) => (e.scrollTop = 2));
  await page.getByTestId('page-chip').click();
  await page.getByRole('dialog').locator('input').fill('50');
  await button('Go').click();
  await page.waitForTimeout(800);
  // Read on, without a jump.
  await page.getByTestId('reading-area').evaluate((e) => (e.scrollTop += e.clientHeight * 0.4));
  await page.waitForTimeout(800);
  const read = await first(page);
  await look('Page by page');
  await look('Continuous');
  expect(await first(page)).toBeGreaterThanOrEqual(read);
});
