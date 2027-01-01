/** What "Merge PDF" asks and says, and the order and words of "Extract pages". */
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { fivePages, limited, locked, signed, widths } from '../shared/mergeInputs';
import { installFakeSavePicker, openPdf, readSaves } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await installFakeSavePicker(page);
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
});

const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer });

async function organizer(page: Page) {
  await page.getByRole('button', { name: 'Pages' }).first().click();
  return page.locator('label:has-text("Merge PDF") input[type=file]');
}

async function saved(page: Page) {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  return PDFDocument.load((await readSaves(page))[0]);
}

test('a locked file that is merged is asked for by its name; a limited one is not asked', async ({
  page,
}) => {
  await openPdf(page, await fivePages(), 'five.pdf', 5);
  await (
    await organizer(page)
  ).setInputFiles([
    file('first.pdf', await locked('one-1', 311)),
    file('limits.pdf', await limited(312)),
    file('second.pdf', await locked('two-2', 313)),
  ]);
  const dialog = page.getByTestId('password-modal');
  await expect(dialog).toContainText('first.pdf');
  await expect(dialog).toContainText('to add its pages to the open one');
  await page.getByTestId('password-input').fill('wrong');
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-error')).toBeVisible();
  await page.getByTestId('password-input').fill('one-1');
  await page.getByTestId('password-submit').click();
  await expect(dialog).toContainText('second.pdf');
  await page.getByTestId('password-input').fill('two-2');
  await page.getByTestId('password-submit').click();
  await expect(page.getByTestId('toast')).toHaveText(
    'Merged 3 PDF files. The pages of “first.pdf” and “second.pdf” were protected by a password. This file has none'
  );
  expect(widths(await saved(page)).slice(5)).toEqual([311, 312, 313]);
});

test('giving up on the password merges nothing and is no fault', async ({ page }) => {
  await openPdf(page, await fivePages(), 'five.pdf', 5);
  const input = await organizer(page);
  await input.setInputFiles([
    file('plain.pdf', await limited(312)),
    file('first.pdf', await locked('x-1', 311)),
  ]);
  await page.getByTestId('password-cancel').click();
  await expect(page.getByTestId('password-modal')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  // The next merge goes through, and is the only one.
  await input.setInputFiles(file('plain.pdf', await limited(312)));
  await expect(page.getByTestId('toast')).toContainText('Merged 1 PDF file');
  expect(widths(await saved(page))).toEqual([301, 302, 303, 304, 305, 312]);
});

test('a merge says that the signature of an added file does not hold', async ({ page }) => {
  await openPdf(page, await fivePages(), 'five.pdf', 5);
  await (
    await organizer(page)
  ).setInputFiles([file('contract.pdf', await signed(311)), file('plain.pdf', await limited(312))]);
  await expect(page.getByTestId('toast')).toContainText(
    'The signature in “contract.pdf” does not hold in the new file. What it shows stays on the page'
  );
  await expect(page.getByTestId('toast')).not.toContainText('plain.pdf');
});

test('a damaged file among those to merge is named, and none is added', async ({ page }) => {
  await openPdf(page, await fivePages(), 'five.pdf', 5);
  await (
    await organizer(page)
  ).setInputFiles([
    file('plain.pdf', await limited(312)),
    file('broken.pdf', Buffer.from('this was a PDF once')),
  ]);
  await expect(page.getByTestId('toast')).toHaveText(
    'Could not merge “broken.pdf”. Make sure it is a valid PDF. No file was added'
  );
  await expect(page.getByRole('button', { name: /^Page 6/ })).toHaveCount(0);
});

async function extract(page: Page, range: string) {
  await page.getByRole('button', { name: /Tools/ }).first().click();
  const card = page.getByTestId('document-tools-card');
  await expect(card).toContainText('in the order you want');
  await card.getByLabel('Page range').fill(range);
  const download = page.waitForEvent('download');
  await card.getByRole('button', { name: 'Extract', exact: true }).click();
  return readFileSync(await (await download).path());
}

test('extracted pages keep the order typed, and their marks and fields with them', async ({ page }) => {
  await openPdf(page, await fivePages(), 'five.pdf', 5);
  await page.getByRole('button', { name: 'Edit & Sign' }).last().click();
  await page.getByRole('button', { name: '✓', exact: true }).click(); // on page 1
  const out = await PDFDocument.load(await extract(page, '3,1,2,1'));
  expect(widths(out)).toEqual([303, 301, 302]);
  expect(out.getForm().getTextField('third').getText()).toBe('on page three');
  expect(out.getForm().getTextField('third').acroField.getWidgets()[0].P()).toBe(out.getPage(0).ref);
  const drawn = out
    .getPages()
    .map((p) => Boolean(p.node.Resources()?.get(PDFName.of('XObject'))?.toString().includes('Image')));
  expect(drawn).toEqual([false, true, false]);
});

const NO_PASSWORD =
  'The new file has no password. To set one, open it and use “Save a password-protected copy”';

async function openLocked(page: Page) {
  await page.goto('/');
  await page.setInputFiles(
    'input[type=file][accept="application/pdf"]',
    file('own.pdf', await locked('k-9', 320))
  );
  await page.getByTestId('password-input').fill('k-9');
  await page.getByTestId('password-submit').click();
  await expect(page.getByLabel('Page number')).toHaveValue('1');
}

test('extracting from a locked file says that the new one has no password', async ({ page }) => {
  await openLocked(page);
  const out = await extract(page, '1');
  await expect(page.getByTestId('toast')).toContainText(NO_PASSWORD);
  expect(widths(await PDFDocument.load(out))).toEqual([320]);
});

test('a final copy of a locked file says that it has no password; the saved file keeps its own', async ({
  page,
}) => {
  await openLocked(page);
  await page.getByTitle('Save options').click();
  await page.getByRole('button', { name: /latten/ }).click();
  await expect(page.getByTestId('toast')).toContainText(NO_PASSWORD);
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  expect(widths(await PDFDocument.load((await readSaves(page))[0]))).toEqual([320]);

  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(2);
  await expect(page.getByTestId('toast')).not.toContainText('no password');
  const kept = (await readSaves(page))[1];
  await expect(PDFDocument.load(kept)).rejects.toThrow(/encrypted/);
  expect(widths(await PDFDocument.load(kept, { password: 'k-9' }))).toEqual([320]);
});
