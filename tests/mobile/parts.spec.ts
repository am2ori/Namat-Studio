/**
 * A document of a phone is read from the app's copy in the parts that are needed. Everything works on it as on one that
 * is held whole, no page holds all of it while it is read, and the copy goes when nothing stands on it.
 */
import { randomBytes } from 'node:crypto';
import {
  concatTransformationMatrix,
  drawObject,
  PDFDocument,
  PDFName,
  popGraphicsState,
  pushGraphicsState,
  StandardFonts,
} from 'pdf-lib';
import { attachEditableMetadataToPdf } from '../../src/services/editablePdf';
import { protectPdfBytes } from '../../src/services/pdfWriter';
import { button, drawn, expect, openFiles, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const toast = (page: Page) => page.getByTestId('toast');
const state = (page: Page) => page.getByTestId('save-state');

/** Pages, each with a picture of its own that does not compress: far more than a part. */
async function scan(pages = 12): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([400, 560]);
    const picture = doc.context.register(
      doc.context.stream(randomBytes(400 * 500), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: 400,
        Height: 500,
        ColorSpace: 'DeviceGray',
        BitsPerComponent: 8,
      })
    );
    page.node.setXObject(PDFName.of('Scan'), picture);
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(400, 0, 0, 500, 0, 0),
      drawObject('Scan'),
      popGraphicsState()
    );
    page.drawText(i === pages ? 'the last page has a heron' : `page ${i}`, { x: 40, y: 530, size: 18, font });
  }
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function openScan(page: Page, bytes: Buffer) {
  await openFiles(page, 'en', [{ name: 'scan.pdf', bytes }]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('scan');
  await drawn(page);
}

const pageCount = async (bytes: Buffer) => (await PDFDocument.load(bytes)).getPageCount();

test('opening, searching and the page pictures read parts, never the whole file', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  await press(page, 'Search');
  await page.getByRole('searchbox').fill('heron');
  // The text is read page by page: once it is there, Enter goes to what was found.
  await expect(page.getByText('1 of 1')).toBeVisible();
  await page.getByRole('searchbox').press('Enter');
  await expect(page.getByTestId('page-chip')).toContainText('12 / 12');
  await drawn(page, 12);
  await press(page, 'Close search');
  await press(page, 'Pages');
  await expect(page.locator('main img').first()).toBeVisible();
  expect(phone.reads.parts).toBeGreaterThan(5);
  expect(phone.reads.whole).toBe(0);
});

test('pages are changed, undone, shared, printed and saved on a document read in parts', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  await press(page, 'Share');
  await expect.poll(() => phone.shared.length).toBe(1);
  expect(await pageCount(phone.shared[0].bytes)).toBe(12);
  await press(page, 'More');
  await press(page, 'Print');
  await expect.poll(() => phone.printed.length).toBe(1);
  expect(await pageCount(phone.printed[0].bytes)).toBe(12);

  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('Rotated');
  await drawn(page);
  await press(page, 'Fill & sign');
  await press(page, 'Undo');
  await press(page, 'Done');
  await expect(state(page)).toHaveText('Nothing to save');
  await drawn(page);

  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(state(page)).toHaveText('Unsaved changes');
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(state(page)).toHaveText('Nothing to save');
  expect(await pageCount(phone.saved[0].bytes)).toBe(12);
  expect((await PDFDocument.load(phone.saved[0].bytes)).getPage(0).getRotation().angle).toBe(90);
});

test('copies go when nothing stands on them: opened twice, and closed', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const bytes = await scan();
  await openScan(page, bytes);
  await expect.poll(() => phone.held()).toBe(1);
  // The same document again: its tab is shown, and the second copy goes.
  await openFiles(page, 'en', [{ name: 'scan.pdf', bytes, again: true }]);
  await expect.poll(() => phone.reads.parts).toBeGreaterThan(0);
  await expect.poll(() => phone.held()).toBe(1);
  await expect(page.getByTestId('document-count')).toHaveCount(0);
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await press(page, 'Close document');
  await expect.poll(() => phone.held()).toBe(0);
});

test('a copy that disappears under an open document is said', async ({ page, errors }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const bytes = await scan();
  phone.goneAfter = bytes.length / 2; // not a moment: a fast page has read all of it by then, and misses nothing
  await openScan(page, bytes);
  await expect(toast(page)).toContainText('can no longer be read');
  errors.length = 0; // the app writes it to the console
});

test('closing a document while a part of it is being read leaves no fault behind', async ({ page }) => {
  await start(page, 'en');
  await openScan(page, await scan());
  await press(page, 'Search');
  await page.getByRole('searchbox').fill('heron');
  await press(page, 'Close search');
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await press(page, 'Close document');
  await expect(page.getByRole('button', { name: 'Open a file', exact: true })).toBeVisible();
});

test('a large scan is not read through when it is opened: its text waits until it is searched', async ({
  page,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const bytes = await scan(130); // over the size up to which the text is read at once
  await openScan(page, bytes);
  await expect.poll(() => phone.held()).toBe(1);
  expect(phone.reads.whole).toBe(0);
  // Page 1 and, for every page, the part that says it is there: far less than the file.
  expect(phone.reads.bytes).toBeLessThan(bytes.length / 2);
  await press(page, 'Search');
  await page.getByRole('searchbox').fill('heron');
  await expect(page.getByText('1 of 1')).toBeVisible({ timeout: 60_000 });
});

test('a locked file that also holds edits of ours is listed and opens again', async ({ page }) => {
  await start(page, 'en');
  const doc = await PDFDocument.load(await scan());
  await attachEditableMetadataToPdf(
    doc,
    [],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'numeric' },
    { title: 't', author: '', subject: '', keywords: '' }
  );
  const locked = Buffer.from(await protectPdfBytes(await doc.save(), 'open-me'));
  // The copy is released as soon as it became no document; reading it after that finds nothing.
  phoneOf(page).slowWhole = 300;
  // Not a file that can be opened again from where it is: the list keeps its own copy, still locked.
  await openFiles(page, 'en', [{ name: 'locked.pdf', bytes: locked, isLasting: false }]);
  await page.getByRole('dialog').locator('input[type=password]').fill('open-me');
  await page.keyboard.press('Enter');
  await drawn(page);
  await press(page, 'Back to files');
  await expect(page.locator('main li')).toHaveCount(1);
  await page.reload();
  await page.locator('main li > button').first().click();
  await page.getByRole('dialog').locator('input[type=password]').fill('open-me');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('page-chip')).toContainText('1 / 12');
});

test('a page that comes back after its copies are gone opens the file again', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  await press(page, 'Back to files');
  await expect(page.locator('main li img')).toBeVisible();
  await phone.newPage();
  await page.locator('main li > button').first().click();
  await drawn(page);
  await press(page, 'Pages');
  await expect(page.locator('main img').nth(3)).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
});

test('a second save asks the native side what the file holds, and reads it only to build the new one', async ({
  page,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  const change = async () => {
    await press(page, 'Fill & sign');
    await press(page, 'Check mark');
    await press(page, 'Done');
  };
  for (const saves of [1, 2]) {
    await change();
    const before = phone.reads.whole;
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(() => phone.saved.length).toBe(saves);
    await expect(state(page)).toHaveText('Nothing to save');
    expect(phone.reads.whole - before).toBe(1);
  }
});

test('pictures of pages and a part of the pages are exported from a document read in parts', async ({
  page,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  await press(page, 'Tools');
  await press(page, 'Export');
  await press(page, 'Page as picture');
  await expect.poll(() => phone.saved.length).toBe(1);
  expect(phone.saved[0].name).toMatch(/\.png$/);
  await press(page, 'Pages');
  await press(page, 'Select pages');
  await page.getByRole('button', { name: 'Page 2', exact: true }).click();
  await page.getByRole('button', { name: 'Page 3', exact: true }).click();
  await press(page, 'Extract');
  await expect.poll(() => phone.saved.length).toBe(2);
  expect(await pageCount(phone.saved[1].bytes)).toBe(2);
});

const mark = async (page: Page) => {
  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Done');
};

test('the draft of a mark on a document read in parts is made by the app, and opens without the copy', async ({
  page,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openScan(page, await scan());
  await mark(page);
  await expect.poll(() => phone.drafts.size).toBe(1);
  expect(phone.reads.whole).toBe(0);
  expect(phone.appended).toBe(0);
  expect([...phone.drafts.values()][0].bytes.length).toBeGreaterThan(2_000_000);

  // The copy is released, and the file itself cannot be reached any more: the draft has all of it.
  await press(page, 'Back to files');
  await expect(page.locator('main li')).toHaveCount(1);
  phone.faults.reopen = 'UNREADABLE';
  await phone.newPage();
  await page.locator('main li > button').first().click();
  await drawn(page);
  await expect(page.getByTestId('page-chip')).toContainText('1 / 12');
  await expect(page.locator('[data-testid="reading-area"] [data-annotation-id]')).toHaveCount(1);
});

for (const code of ['UNIMPLEMENTED', 'NO_COPY']) {
  test(`where the app answers ${code}, the draft goes through the page`, async ({ page }) => {
    await start(page, 'en');
    const phone = phoneOf(page);
    phone.faults.stageCopy = code;
    await openScan(page, await scan());
    await mark(page);
    await expect.poll(() => phone.drafts.size).toBe(1);
    expect(phone.reads.whole).toBe(1);
    expect(phone.appended).toBeGreaterThan(0);
  });
}
