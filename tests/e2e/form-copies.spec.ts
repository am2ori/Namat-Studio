/** Copies of a filled form: the lighter one and the one with a password can still be filled in, the final one not. */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';
import { boxesOf, expectLooks, fill, filled, fullForm, looksOf, signedFile, valuesOf } from '../shared/forms';

async function open(page: Page, bytes: Buffer) {
  await installFakeSavePicker(page);
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'form.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

async function toolsCard(page: Page) {
  await page.getByRole('button', { name: /Tools/ }).first().click();
  return page.getByTestId('document-tools-card');
}

async function firstSave(page: Page) {
  await expect.poll(async () => (await readSaves(page)).length, { timeout: 30_000 }).toBe(1);
  return (await readSaves(page))[0];
}

/** A form with a second page that has a picture heavy enough to shrink. */
async function withPicture(page: Page, bytes: Buffer) {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1600;
    const context = canvas.getContext('2d')!;
    const data = context.createImageData(1600, 1600);
    for (let i = 0; i < data.data.length; i++) data.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
    context.putImageData(data, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.95);
  });
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  doc.addPage([400, 400]).drawImage(await doc.embedJpg(url), { x: 50, y: 50, width: 300, height: 300 });
  return Buffer.from(await doc.save({ updateFieldAppearances: false }));
}

test('the lighter copy of a filled form can still be filled in', async ({ page }) => {
  await open(page, await withPicture(page, await fullForm()));
  await fill(page, 'en');
  const card = await toolsCard(page);
  await card.getByRole('button', { name: 'Compress and save' }).click();
  const copy = await firstSave(page);
  expect(await valuesOf(copy)).toEqual(filled('en'));
  expectLooks(await looksOf(page, copy, await boxesOf(await fullForm())));
});

test('the copy with a password of a filled form can still be filled in', async ({ page }) => {
  await open(page, await fullForm());
  await fill(page, 'en');
  const card = await toolsCard(page);
  await card.getByLabel('Password').fill('abcd');
  await card.getByRole('button', { name: 'Save protected' }).click();
  expect(await valuesOf(await firstSave(page), 'abcd')).toEqual(filled('en'));
});

/** A form with one field to fill in and one that is signed, its signature to be seen on the page. */
async function signedForm() {
  const doc = await PDFDocument.load(await signedFile());
  const { context } = doc;
  const form = doc.catalog.lookup(PDFName.of('AcroForm'), PDFDict);
  const signature = form.lookup(PDFName.of('Fields'), PDFArray).lookup(0, PDFDict);
  const look = context.stream('0 0.6 0 rg 0 0 100 50 re f', {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 100, 50],
  });
  signature.set(PDFName.of('AP'), context.obj({ N: context.register(look) }));
  doc.catalog.set(PDFName.of('Perms'), context.obj({ DocMDP: signature.get(PDFName.of('V')) }));
  const name = doc.getForm().createTextField('name');
  name.setText('Omar');
  name.addToPage(doc.getPage(0), { x: 50, y: 300, width: 200, height: 24 });
  form.set(PDFName.of('DA'), PDFString.of('/Helv 0 Tf 0 g'));
  return Buffer.from(await doc.save());
}

test('a copy of a signed form shows the signature, and does not claim to be signed', async ({ page }) => {
  await open(page, await signedForm());
  const card = await toolsCard(page);
  await card.getByLabel('Password').fill('abcd');
  await card.getByRole('button', { name: 'Save protected' }).click();
  const doc = await PDFDocument.load(await firstSave(page), { password: 'abcd' });
  expect(
    doc
      .getForm()
      .getFields()
      .map((f) => f.getName())
  ).toEqual(['name']);
  expect(doc.catalog.get(PDFName.of('Perms'))).toBeUndefined();
  const { greenOn } = await import('../shared/pageLook');
  const seen = await greenOn(page, Buffer.from(await doc.save({ updateFieldAppearances: false })));
  expect(seen).toBeTruthy();
});
