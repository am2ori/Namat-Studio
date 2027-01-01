/** A filled form keeps its answers in its fields, where every program finds them. */
import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';
import {
  boxesOf,
  changedElsewhere,
  expectLooks,
  fill,
  filled,
  fullForm,
  looksOf,
  valuesOf,
} from '../shared/forms';

async function openForm(page: Page, bytes: Buffer, lang: 'ar' | 'en') {
  await page.addInitScript((l) => localStorage.setItem('namat_lang', l), lang);
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'form.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

const save = async (page: Page, count: number) => {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return (await readSaves(page))[count - 1];
};

/** Every widget that has something to show has an appearance for it, and nobody else is to draw one. */
async function looksAreKept(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  expect(form.acroForm.dict.get(PDFName.of('NeedAppearances'))).toBeUndefined();
  for (const field of form.getFields()) {
    for (const widget of field.acroField.getWidgets()) {
      expect(widget.getNormalAppearance(), field.getName()).toBeTruthy();
    }
  }
}

for (const lang of ['ar', 'en'] as const) {
  test(`every kind of field holds its answer in the saved file, and another's change wins (${lang})`, async ({
    page,
  }) => {
    await installFakeSavePicker(page);
    await openForm(page, await fullForm(), lang);
    await fill(page, lang);
    const saved = await save(page, 1);
    expect(await valuesOf(saved)).toEqual(filled(lang));
    await looksAreKept(saved);
    expectLooks(await looksOf(page, saved, await boxesOf(await fullForm())));

    const theirs = await changedElsewhere(saved);
    await openForm(page, theirs, lang);
    await expect(page.locator('[title$=": name"] input')).toHaveValue('Omar Changed');
    await expect(page.locator('[title$=": agree"] button')).toHaveText('');
    await expect(page.locator('[title$=": person.city"] input')).toHaveValue(filled(lang).city);
    await page.locator('[title$=": person.city"] input').fill('Irbid');
    const again = await valuesOf(await save(page, 1));
    expect(again).toEqual({ ...filled(lang), name: 'Omar Changed', agree: false, city: 'Irbid' });
  });
}

test('the final copy keeps the answers and the frames, and has no fields any more', async ({ page }) => {
  await installFakeSavePicker(page);
  const empty = await fullForm();
  await openForm(page, empty, 'en');
  await fill(page, 'en');
  await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByTitle('Save Options').click();
  await page.getByRole('button', { name: 'Flatten & Export Final PDF' }).last().click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const final = (await readSaves(page))[0];
  expectLooks(await looksOf(page, final, await boxesOf(empty)));
  expect((await PDFDocument.load(final)).getForm().getFields()).toHaveLength(0);
});

test('a file with a certificate signature says that saving breaks it', async ({ page }) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage();
  const { context } = doc;
  const signature = context.register(
    context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of('signature'),
      Rect: [10, 10, 110, 60],
      V: { Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 0, 0, 0], Contents: PDFHexString.of('00') },
    })
  );
  sheet.node.set(PDFName.of('Annots'), context.obj([signature]));
  doc.catalog.set(PDFName.of('AcroForm'), context.obj({ SigFlags: 3, Fields: [signature] }));
  await openForm(page, Buffer.from(await doc.save()), 'en');
  await expect(page.getByTestId('toast')).toContainText('breaks the signature');
});
