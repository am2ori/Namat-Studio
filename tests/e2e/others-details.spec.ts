/** Title, author and the rest of what a document says about itself belong to whoever made it. */
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

async function of(bytes: Buffer) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  return {
    title: doc.getTitle() ?? '',
    author: doc.getAuthor() ?? '',
    subject: doc.getSubject() ?? '',
    keywords: doc.getKeywords() ?? '',
    creator: doc.getCreator() ?? '',
  };
}

async function save(page: import('@playwright/test').Page, count: number) {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return of((await readSaves(page))[count - 1]);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await installFakeSavePicker(page);
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
});

test('a save keeps the title, author and program of another person’s document', async ({ page }) => {
  const doc = await PDFDocument.load(await makeSamplePdf(2));
  doc.setTitle('Lease of flat 4');
  doc.setAuthor('Nora Hale');
  doc.setCreator('Writer');
  await openPdf(page, Buffer.from(await doc.save()), 'scan-0042.pdf', 2);
  await page.getByRole('button', { name: 'Rotate' }).first().click();
  const kept = {
    title: 'Lease of flat 4',
    author: 'Nora Hale',
    subject: '',
    keywords: '',
    creator: 'Writer',
  };
  expect(await save(page, 1)).toEqual(kept);

  await page.getByRole('button', { name: 'Tools & Export' }).click();
  await expect(page.getByLabel('Author')).toHaveValue('Nora Hale');
  await page.getByLabel('Author').fill('Peter Quill');
  expect(await save(page, 2)).toEqual({ ...kept, author: 'Peter Quill' });
});

test('a document that names nobody is given nobody', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'scan-0042.pdf', 2);
  await page.getByRole('button', { name: 'Rotate' }).first().click();
  expect(await save(page, 1)).toMatchObject({ title: '', author: '', subject: '', keywords: '' });
});
