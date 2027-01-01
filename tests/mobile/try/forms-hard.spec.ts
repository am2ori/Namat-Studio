/** Forms of the harder kind. Each test makes its own form and needs no program from outside. */
import type { Page } from '@playwright/test';
import { degrees, PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';

async function open(page: Page, make: (doc: PDFDocument) => void) {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]).drawText('.', { x: 1, y: 1, font: await doc.embedFont(StandardFonts.Helvetica) });
  make(doc);
  await page.setViewportSize({ width: 834, height: 1194 });
  await start(page, 'en', 1, { waiting: [{ name: 'form.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
}
const boxes = (page: Page) => page.locator('[data-testid="reading-area"] input');
async function saved(page: Page) {
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  return (await PDFDocument.load(phoneOf(page).saved[0].bytes)).getForm();
}

test('on a turned page a short answer is not said to be too long', async ({ page }) => {
  await open(page, (doc) => {
    const sheet = doc.getPage(0);
    // A box that is wide along the page as it was made: upright text before the page is turned.
    doc.getForm().createTextField('when').addToPage(sheet, { x: 100, y: 600, width: 200, height: 22 });
    sheet.setRotation(degrees(90));
  });
  await boxes(page).first().fill('07/04/2026');
  await boxes(page).first().blur();
  await page.waitForTimeout(1500);
  // Looked at once: a message that goes away again was still said.
  expect(await page.getByText(/too long for its field/).count()).toBe(0);
});

test('a calculated total is not left as it was', async ({ page }) => {
  await open(page, (doc) => {
    const form = doc.getForm();
    for (const [i, name] of ['price', 'count', 'total'].entries())
      form
        .createTextField(name)
        .addToPage(doc.getPage(0), { x: 100, y: 600 - 40 * i, width: 200, height: 22 });
    form.getTextField('total').setText('12');
    form.getTextField('total').acroField.dict.set(
      PDFName.of('AA'),
      doc.context.obj({
        C: { S: 'JavaScript', JS: PDFString.of('AFSimple_Calculate("PRD", new Array("price", "count"));') },
      })
    );
  });
  await boxes(page).nth(0).fill('5');
  await boxes(page).nth(1).fill('6');
  expect((await saved(page)).getTextField('total').getText() ?? '').not.toBe('12');
});

test('two boxes of one field show the same answer', async ({ page }) => {
  await open(page, (doc) => {
    const field = doc.getForm().createTextField('twice');
    for (const x of [100, 320]) field.addToPage(doc.getPage(0), { x, y: 600, width: 180, height: 22 });
  });
  await boxes(page).first().fill('NEW ANSWER');
  await expect(boxes(page).nth(1)).toHaveValue('NEW ANSWER');
});

test('a list that takes several shows every one that is chosen', async ({ page }) => {
  await open(page, (doc) => {
    const list = doc.getForm().createOptionList('fruits');
    list.addOptions(['Apple', 'Fig', 'Date']);
    list.addToPage(doc.getPage(0), { x: 100, y: 500, width: 150, height: 90 });
    list.enableMultiselect();
    list.select(['Apple', 'Date']);
    // As other programs write them.
    list.acroField.dict.set(
      PDFName.of('V'),
      doc.context.obj([PDFHexString.fromText('Apple'), PDFHexString.fromText('Date')])
    );
  });
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Form fields', exact: true }).click();
  const list = page.getByRole('dialog').last().locator('select');
  await expect(list).toHaveAttribute('multiple', '');
  expect(await list.evaluate((s: HTMLSelectElement) => [...s.selectedOptions].map((o) => o.value))).toEqual([
    'Apple',
    'Date',
  ]);
});
