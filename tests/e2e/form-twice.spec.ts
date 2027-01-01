/** One field with two boxes: one answer, on the screen and in the file. */
import { PDFDocument } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';
import { textOf } from '../shared/pageLook';

test('typing in one box shows in the other at once, and the file has the one answer', async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  const field = doc.getForm().createTextField('twice');
  field.addToPage(doc.getPage(0), { x: 100, y: 600, width: 180, height: 22 });
  field.addToPage(doc.getPage(0), { x: 320, y: 600, width: 180, height: 22 });
  field.addToPage(doc.getPage(1), { x: 100, y: 600, width: 180, height: 22 });
  await installFakeSavePicker(page);
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'twice.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await doc.save()),
  });
  const boxes = page.locator('input[type=text][dir=auto]');
  await boxes.first().fill('NEW ANSWER');
  for (const n of [1, 2]) await expect(boxes.nth(n)).toHaveValue('NEW ANSWER');
  await boxes.nth(1).fill('LAST ANSWER');
  await expect(boxes.first()).toHaveValue('LAST ANSWER');
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const saved = (await readSaves(page))[0];
  expect((await PDFDocument.load(saved)).getForm().getTextField('twice').getText()).toBe('LAST ANSWER');
  expect(await textOf(page, saved)).toEqual([]);
});
