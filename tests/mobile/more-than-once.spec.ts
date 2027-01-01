/** A document that arrives while another is edited, and a nervous thumb. */
import { PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { drawn, expect, openFiles, phoneOf, start, test } from './helpers';

async function pages(count: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const marks = (page: Page) => page.locator('[data-testid="reading-area"] [data-annotation-id]');

test('a document that arrives while one is edited is shown to be read, by its name', async ({ page }) => {
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'first.pdf', bytes: await pages(1) }]);
  await drawn(page);
  await button(page, 'Fill & sign').click();
  await button(page, 'Check mark').click();
  await phoneOf(page).send([{ name: 'second.pdf', bytes: await pages(2) }]);
  await expect(page.getByTestId('document-name')).toHaveText('second');
  await expect(button(page, 'Fill & sign')).toBeVisible();
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^first\.pdf/ })
    .click();
  await expect(marks(page)).toHaveCount(1);
});

test('what adds something adds one when it is pressed twice', async ({ page }) => {
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'a.pdf', bytes: await pages(1) }]);
  await drawn(page);
  const twice = async (name: string) => {
    const box = (await button(page, name).boundingBox())!;
    const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(80);
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(1200);
  };
  await button(page, 'Fill & sign').click();
  await twice('Check mark');
  await expect(marks(page)).toHaveCount(1);
  await twice('Date');
  await expect(marks(page)).toHaveCount(2);
  await button(page, 'Done').click();
  await button(page, 'Pages').click();
  const cards = page.locator('[data-page-card]');
  await twice('Blank page');
  await expect(cards).toHaveCount(2);
  await button(page, 'Select pages').click();
  await cards.first().getByRole('button').click();
  await twice('Duplicate');
  await expect(cards).toHaveCount(3);
});
