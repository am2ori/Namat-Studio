/** What only a phone can do or get wrong, through the stand-in for the native part. */
import { PDFDocument } from 'pdf-lib';
import { button, expect, marks, openFiles, openSample, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const change = async (page: Page) => {
  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Done');
};
const save = (page: Page) => page.getByRole('button', { name: /^Save/ }).click();
const state = (page: Page) => page.getByTestId('save-state');
const toast = (page: Page) => page.getByTestId('toast');

test('save writes into the file, or asks for a place when it may not', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await change(page);
  await save(page);
  await expect(toast(page)).toContainText('Saved into the file you opened');
  expect(phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  expect((await PDFDocument.load(phone.saved[0].bytes)).getPageCount()).toBe(4);

  phone.faults.overwrite = 'not-writable';
  await change(page);
  await save(page);
  await expect.poll(() => phone.saved.map((s) => s.how)).toEqual(['overwrite', 'saveAs']);
  await expect(state(page)).toHaveText('Nothing to save');
});

for (const fault of ['NO_SPACE', 'NO_ACCESS', 'cancelled']) {
  test(`a save that ends in ${fault} leaves the changes marked as not saved`, async ({
    page,
    samples,
    errors,
  }) => {
    await start(page, 'en');
    const phone = phoneOf(page);
    await openSample(page, 'en', samples);
    await change(page);
    phone.faults.overwrite = fault === 'cancelled' ? 'not-writable' : fault;
    if (fault === 'cancelled') phone.faults.saveAs = 'cancelled';
    await save(page);
    if (fault !== 'cancelled') await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
    await expect(state(page)).toHaveText('Unsaved changes');
    await expect(marks(page)).toHaveCount(1);
    expect(phone.saved).toEqual([]);
    errors.length = 0; // the app writes the refusal to the console, as it should
  });
}

test('documents sent from other apps open, also the one that started the app', async ({ page, samples }) => {
  await start(page, 'en', 1, { waiting: [{ name: 'sent-first.pdf', bytes: samples.en }] });
  const phone = phoneOf(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('sent-first');
  await phone.send([{ name: 'sent-later.pdf', bytes: samples.ar }]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('sent-later');
  await expect(page.getByTestId('document-count')).toHaveText('2');
  await phone.send([], ['broken.pdf']);
  await expect(toast(page)).toContainText('broken.pdf');
});

test('going back from the picker, and a file that cannot be read', async ({ page, errors }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openFiles(page, 'en', []);
  await expect(button(page, '', 'Open a file', 'en')).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  phone.faults.pick = 'UNREADABLE';
  await openFiles(page, 'en', []);
  await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
  errors.length = 0;
});

test('a recent file is opened again from where it is', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'kept.pdf');
  await press(page, 'Back to files');
  await expect(page.locator('main li img')).toBeVisible(); // the entry is written
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');
  await change(page);
  await save(page);
  await expect.poll(() => phone.saved.map((s) => s.how)).toEqual(['overwrite']);
});
