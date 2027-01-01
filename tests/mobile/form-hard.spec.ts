/** On a phone: a total is worked out, and the list of fields has one line for a field and all choices of a list. */
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { drawn, expect, openFiles, phoneOf, start, test } from './helpers';

test('a total, a field with two boxes and a list that takes several', async ({ page }) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  const form = doc.getForm();
  const at = (y: number, x = 100) => ({ x, y, width: 180, height: 22 });
  for (const [i, name] of ['price', 'count', 'total'].entries())
    form.createTextField(name).addToPage(sheet, at(600 - 40 * i));
  const total = form.getTextField('total').acroField.dict;
  total.set(
    PDFName.of('AA'),
    doc.context.obj({
      C: { S: 'JavaScript', JS: PDFString.of('AFSimple_Calculate("SUM", new Array("price", "count"));') },
    })
  );
  const twice = form.createTextField('twice');
  twice.addToPage(sheet, at(400));
  twice.addToPage(sheet, at(400, 320));
  const list = form.createOptionList('fruits');
  list.addOptions(['Apple', 'Fig', 'Date']);
  list.addToPage(sheet, { x: 100, y: 250, width: 150, height: 90 });
  list.enableMultiselect();

  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'form.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Form fields', exact: true }).click();
  const fields = page.getByRole('dialog').last();
  await expect(fields.locator('input')).toHaveCount(4); // price, count, total, and twice once
  await fields.locator('input').nth(0).fill('2');
  await fields.locator('input').nth(1).fill('3');
  await expect(fields.locator('input').nth(2)).toHaveValue('5');
  await fields.locator('input').nth(3).fill('both');
  await fields.locator('select').selectOption(['Apple', 'Date']);
  // Back from the list, and then from "More".
  await page.getByRole('dialog').last().getByRole('button', { name: 'Close' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const saved = (await PDFDocument.load(phoneOf(page).saved[0].bytes)).getForm();
  expect(saved.getTextField('total').getText()).toBe('5');
  expect(saved.getTextField('twice').getText()).toBe('both');
  expect(saved.getOptionList('fruits').getSelected()).toEqual(['Apple', 'Date']);
});
