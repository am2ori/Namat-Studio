/** A list that takes several answers shows and keeps every one of them. */
import { PDFDocument, PDFHexString, PDFName, PDFArray } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';
import { spyOnWriting, written } from '../shared/textMarks';
import { textOf } from '../shared/pageLook';

async function fruits() {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const list = doc.getForm().createOptionList('fruits');
  list.addOptions(['Apple', 'Fig', 'Date', 'تين']);
  list.addToPage(doc.getPage(0), { x: 100, y: 500, width: 150, height: 90 });
  list.enableMultiselect();
  list.select(['Apple', 'Date']);
  // As other programs write them.
  list.acroField.dict.set(
    PDFName.of('V'),
    doc.context.obj([PDFHexString.fromText('Apple'), PDFHexString.fromText('Date')])
  );
  return Buffer.from(await doc.save());
}

test('every chosen answer is shown, can be changed, and is written with its places in the list', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  await spyOnWriting(page);
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'fruits.pdf',
    mimeType: 'application/pdf',
    buffer: await fruits(),
  });
  const list = page.locator('[data-page-number="1"] select');
  const chosen = () => list.evaluate((s: HTMLSelectElement) => [...s.selectedOptions].map((o) => o.value));
  await expect(list).toHaveAttribute('multiple', '');
  expect(await chosen()).toEqual(['Apple', 'Date']);
  await list.selectOption(['Fig', 'Date', 'تين']);
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const saved = (await readSaves(page))[0];
  const doc = await PDFDocument.load(saved);
  const field = doc.getForm().getOptionList('fruits');
  expect(field.getSelected()).toEqual(['Fig', 'Date', 'تين']);
  expect(String(field.acroField.dict.lookup(PDFName.of('I'), PDFArray))).toBe('[ 1 2 3 ]');
  const drawn = (await written(page)).map((w) => w.text);
  for (const word of ['Fig', 'Date', 'تين']) expect(drawn).toContain(word);

  // The final copy draws them all, and their words can be found.
  await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByTitle('خيارات الحفظ').click();
  await page
    .getByRole('button', { name: /تصدير نسخة مسطّحة/ })
    .last()
    .click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(2);
  expect(await textOf(page, (await readSaves(page))[1])).toEqual(['Fig', 'Date', 'تين']);
});
