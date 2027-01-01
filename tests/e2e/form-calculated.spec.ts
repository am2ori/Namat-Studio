/** Totals of a form: the standard calculations are worked out here, without running any script of the file. */
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';

async function invoice(totalScript: string) {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const form = doc.getForm();
  const script = (js: string) => ({ S: 'JavaScript', JS: PDFString.of(js) });
  for (const [i, name] of ['price', 'count', 'total'].entries()) {
    form.createTextField(name).addToPage(doc.getPage(0), { x: 100, y: 600 - 40 * i, width: 200, height: 22 });
  }
  const total = form.getTextField('total');
  total.setText('12');
  total.enableReadOnly();
  total.acroField.dict.set(
    PDFName.of('AA'),
    doc.context.obj({
      C: script(totalScript),
      F: script('AFNumber_Format(2, 0, 0, 0, "", false);'),
    })
  );
  form.acroForm.dict.set(PDFName.of('CO'), doc.context.obj([total.ref]));
  return Buffer.from(await doc.save());
}

async function open(page: Page, bytes: Buffer) {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await installFakeSavePicker(page);
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'invoice.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.locator('[data-page-number="1"] input[type=text]').nth(2).waitFor();
}

const inputs = (page: Page) => page.locator('[data-page-number="1"] input[type=text]');
const totalSaved = async (page: Page) => {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  return (await PDFDocument.load((await readSaves(page))[0])).getForm().getTextField('total').getText() ?? '';
};

test('a product of two fields is worked out, shown and saved, as the form writes numbers', async ({
  page,
}) => {
  await open(page, await invoice('AFSimple_Calculate("PRD", new Array("price", "count"));'));
  await inputs(page).nth(0).fill('1,250.5');
  await inputs(page).nth(1).fill('6');
  await expect(inputs(page).nth(2)).toHaveValue('7,503.00');
  await expect(inputs(page).nth(2)).toHaveAttribute('readonly', '');
  expect(await totalSaved(page)).toBe('7,503.00');
});

test('any other calculation is said once, and its field can be filled by hand', async ({ page }) => {
  await open(page, await invoice('event.value = this.getField("price").value * 1.15;'));
  await inputs(page).nth(0).fill('5');
  await expect(page.getByTestId('toast')).toContainText('calculated by another program');
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 10_000 });
  await inputs(page).nth(1).fill('6');
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await inputs(page).nth(2).fill('5.75');
  expect(await totalSaved(page)).toBe('5.75');
});
