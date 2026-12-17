import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { makeSamplePdf, openPdf } from './helpers';

const toolbarOf = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

async function makeFormPdf(pages: number, fieldName: string, value: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const first = doc.addPage([400, 300]);
  for (let i = 1; i < pages; i++) doc.addPage([400, 300]);
  const field = doc.getForm().createTextField(fieldName);
  field.setText(value);
  field.addToPage(first, { x: 50, y: 200, width: 200, height: 24 });
  return Buffer.from(await doc.save());
}

/** True when the page carries an image (the app draws edits as one transparent image on the page). */
function hasImageOverlay(doc: PDFDocument, index: number): boolean {
  const resources = doc.getPage(index).node.Resources();
  const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  return !!xobjects && xobjects.keys().length > 0;
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('merging a file with a form brings its fields along, on the right pages', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'base.pdf', 2);
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();

  await page.locator('label:has(input[type=file]):has-text("دمج") input[type=file]').setInputFiles({
    name: 'extra.pdf',
    mimeType: 'application/pdf',
    buffer: await makeFormPdf(2, 'mergedName', 'from-the-merged-file'),
  });
  await expect(page.getByText('تم دمج 1 ملف بنجاح!')).toBeVisible();

  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('نموذج تفاعلي (1)')).toBeVisible();

  // the field sits on page 3 (the first page of the merged file) and keeps its value
  const field = page.locator('main [data-page-number="3"] input[type=text]');
  await expect(field).toHaveCount(1);
  await expect(field).toHaveValue('from-the-merged-file');
  await expect(page.locator('main [data-page-number="1"] input[type=text]')).toHaveCount(0);
});

test('merging two files with forms keeps every field separate', async ({ page }) => {
  await openPdf(page, await makeFormPdf(2, 'nameA', 'value-A'), 'a.pdf', 2);
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
  await page.locator('label:has(input[type=file]):has-text("دمج") input[type=file]').setInputFiles({
    name: 'b.pdf',
    mimeType: 'application/pdf',
    buffer: await makeFormPdf(2, 'nameB', 'value-B'),
  });
  await expect(page.getByText('تم دمج 1 ملف بنجاح!')).toBeVisible();
  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('نموذج تفاعلي (2)')).toBeVisible();

  const first = page.locator('main [data-page-number="1"] input[type=text]');
  const third = page.locator('main [data-page-number="3"] input[type=text]');
  await expect(first).toHaveValue('value-A');
  await expect(third).toHaveValue('value-B');

  // editing one must not touch the other
  await first.fill('changed-A');
  await expect(first).toHaveValue('changed-A');
  await expect(third).toHaveValue('value-B');
});

test('extracting pages keeps the edits made on them', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3), 'three.pdf', 3);
  const bar = toolbarOf(page);

  // an edit on page 1 only (a check mark)
  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await bar.getByRole('button', { name: '✓' }).click();

  await bar.getByRole('button', { name: 'الصفحات' }).first().click();
  await page.getByRole('button', { name: 'صفحة 1', exact: true }).click();
  await page.getByRole('button', { name: 'صفحة 2', exact: true }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'استخراج المحدد (2)' }).click(),
  ]);
  const extracted = await PDFDocument.load(readFileSync((await download.path())!));
  expect(extracted.getPageCount()).toBe(2);
  expect(hasImageOverlay(extracted, 0)).toBe(true); // page 1 carries the check mark
  expect(hasImageOverlay(extracted, 1)).toBe(false); // page 2 was never edited
});
