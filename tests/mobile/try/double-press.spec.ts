/** A nervous thumb: the second of two quick presses does nothing that the person did not ask for. */
import type { Locator, Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { textOf } from './tools';

async function begin(page: Page) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 4; i++)
    doc.addPage([595, 842]).drawText(`Leaf ${i}`, { x: 60, y: 760, size: 30, font });
  await start(page, 'en', 1, { waiting: [{ name: 'doc.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
}

/** Two taps at one place, faster than the screen changes under a person's eyes. */
async function twice(page: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(2500);
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('"Delete" pressed twice deletes the chosen page and no other', async ({ page }) => {
  await begin(page);
  await button(page, 'Pages').click();
  await button(page, 'Select pages').click();
  await page.locator('[data-page-card]').nth(1).getByRole('button').click();
  await twice(page, button(page, 'Delete'));
  await button(page, 'End selecting').click();
  await button(page, 'Done').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  expect(textOf(phoneOf(page).saved[0].bytes).match(/Leaf \d/g)).toEqual(['Leaf 1', 'Leaf 3', 'Leaf 4']);
});

test('"Done" under the words pressed twice adds nothing else', async ({ page }) => {
  await begin(page);
  await button(page, 'Fill & sign').click();
  await button(page, 'Text').click();
  const sheet = (await page.getByTestId('reading-area').boundingBox())!;
  await page.touchscreen.tap(sheet.x + sheet.width / 2, sheet.y + sheet.height * 0.4);
  await page.getByRole('dialog').getByRole('textbox').fill('hello');
  await twice(page, page.getByRole('dialog').getByRole('button', { name: 'Done' }));
  await expect(page.locator('[data-testid="reading-area"] [data-annotation-id]')).toHaveCount(1);
});

test('"Place signature" pressed twice adds nothing else', async ({ page }) => {
  await begin(page);
  await button(page, 'Fill & sign').click();
  await button(page, 'Signature').click();
  await button(page, 'Type name').click();
  await page.getByLabel('Your name').fill('Sample');
  await twice(page, button(page, 'Place signature on the page'));
  await expect(page.locator('[data-testid="reading-area"] [data-annotation-id]')).toHaveCount(1);
});
