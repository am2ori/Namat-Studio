/** Many people press everything twice: the second of two quick presses does nothing that the person did not ask for. */
import type { Locator, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, marks, phoneOf, start, test } from './helpers';

/** Four pages, told apart by their width: 401, 402, 403 and 404. */
async function begin(page: Page) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 4; i++) doc.addPage([400 + i, 600]).drawText('.', { x: 1, y: 1 });
  await start(page, 'en', 1, { waiting: [{ name: 'doc.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
}

/** Two taps at one place, faster than the screen changes under a person's eyes. */
async function twice(page: Page, button: Locator, pause: number) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(pause);
  await page.touchscreen.tap(...at);
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function savedPages(page: Page) {
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const doc = await PDFDocument.load(phoneOf(page).saved[0].bytes);
  return doc.getPages().map((p) => Math.round(p.getWidth()) - 400);
}

for (const pause of [0, 40, 150, 400]) {
  test(`"Delete" pressed twice, ${pause} ms apart, deletes the chosen page and no other`, async ({
    page,
  }) => {
    await begin(page);
    await button(page, 'Pages').click();
    await button(page, 'Select pages').click();
    await page.locator('[data-page-card]').nth(1).getByRole('button').click();
    await twice(page, button(page, 'Delete'), pause);
    await expect(page.locator('[data-page-card]')).toHaveCount(3);
    await button(page, 'End selecting').click();
    await button(page, 'Done').click();
    expect(await savedPages(page)).toEqual([1, 3, 4]);
  });
}

test('pages chosen and turned at once are the chosen ones', async ({ page }) => {
  await begin(page);
  await button(page, 'Pages').click();
  await button(page, 'Select pages').click();
  await page.locator('[data-page-card]').nth(1).getByRole('button').click();
  // Three buttons before the first of them is done.
  const handles = await Promise.all(
    ['Turn right', 'Turn right', 'Delete'].map((name) => button(page, name).elementHandle())
  );
  await page.evaluate((buttons) => buttons.forEach((b) => (b as HTMLElement).click()), handles);
  await expect(page.locator('[data-page-card]')).toHaveCount(3);
  await button(page, 'End selecting').click();
  await button(page, 'Done').click();
  expect(await savedPages(page)).toEqual([1, 3, 4]);
});

for (const pause of [40, 150, 300]) {
  test(`"Done" under the words pressed twice, ${pause} ms apart, adds nothing else`, async ({ page }) => {
    await begin(page);
    await button(page, 'Fill & sign').click();
    await button(page, 'Text').click();
    const area = (await page.getByTestId('reading-area').boundingBox())!;
    await page.touchscreen.tap(area.x + area.width / 2, area.y + area.height * 0.4);
    await page.getByRole('dialog').getByRole('textbox').fill('hello');
    await twice(page, page.getByRole('dialog').getByRole('button', { name: 'Done' }), pause);
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.waitForTimeout(600);
    await expect(marks(page)).toHaveCount(1);
  });

  test(`"Place signature" pressed twice, ${pause} ms apart, adds nothing else`, async ({ page }) => {
    await begin(page);
    await button(page, 'Fill & sign').click();
    await button(page, 'Signature').click();
    await button(page, 'Type name').click();
    await page.getByLabel('Your name').fill('Sample');
    await twice(page, button(page, 'Place signature on the page'), pause);
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.waitForTimeout(600);
    await expect(marks(page)).toHaveCount(1);
  });
}

test('the place can be pressed again a moment later', async ({ page }) => {
  await begin(page);
  for (let i = 0; i < 12; i++) {
    // "Done" goes, and "Fill & sign" comes: at once, and with one press each.
    await button(page, 'Fill & sign').click();
    await button(page, 'Done').click();
  }
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.querySelectorAll('body > div[aria-hidden]').length)).toBe(0);
});
