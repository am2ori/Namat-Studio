/** On a tablet: the page that was asked for is the one on the screen, and the one that the actions work on. */
import type { Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, start, test } from '../helpers';

async function longDocument() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 200; i++)
    doc.addPage([595, 842]).drawText(`Page ${i}`, { x: 60, y: 760, size: 24, font });
  return Buffer.from(await doc.save());
}

/** The page in the middle of the reading area. */
const onScreen = (page: Page) =>
  page.locator('[data-testid="reading-area"] [data-page-number]').evaluateAll((pages) => {
    const area = pages[0].closest('[data-testid="reading-area"]')!.getBoundingClientRect();
    const middle = area.top + area.height / 2;
    return Number(
      pages.find((p) => p.getBoundingClientRect().bottom > middle)?.getAttribute('data-page-number')
    );
  });

for (const [name, viewport] of [
  ['a tablet', { width: 834, height: 1194 }],
  ['a phone on its side', { width: 844, height: 390 }],
] as const) {
  test(`${name}: "go to page" shows that page`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await start(page, 'en', 1, { waiting: [{ name: 'long.pdf', bytes: await longDocument() }] });
    await drawn(page);
    await page.getByTestId('reading-area').evaluate((e) => (e.scrollTop = 1));
    await page.getByTestId('page-chip').click();
    await page.getByRole('dialog').locator('input').first().fill('150');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => onScreen(page), { timeout: 5000 }).toBe(150);
  });
}
