/** What "Merge a file" asks and says, and the order and words of "Extract pages", on a phone. */
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { fivePages, limited, locked, signed, widths } from '../shared/mergeInputs';
import { drawn, expect, LANGS, openFiles, phoneOf, start, test, type Lang } from './helpers';

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

async function open(page: Page, lang: Lang, bytes: Buffer) {
  await start(page, lang);
  await openFiles(page, lang, [{ name: 'doc.pdf', bytes }]);
}

async function merge(page: Page, files: { name: string; bytes: Buffer }[]) {
  phoneOf(page).next = files;
  await press(page, /^(Merge a file|دمج ملف)/);
}

async function written(page: Page) {
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  return PDFDocument.load(phoneOf(page).saved[0].bytes);
}

async function save(page: Page) {
  await press(page, /^(Back|Done|رجوع|تم)$/);
  await press(page, /^(Save|حفظ)/);
  return written(page);
}

async function extract(page: Page, range: string) {
  await press(page, /^(Tools|أدوات)$/);
  await press(page, /(Extract pages|استخراج صفحات)/);
  const sheet = page.getByRole('dialog').last();
  await expect(sheet).toContainText(/in the order you want|بالترتيب المطلوب/);
  await sheet.getByRole('textbox').fill(range);
  await press(page, /(Extract into a new file|استخراج إلى ملف جديد)/);
  return written(page);
}

for (const lang of LANGS) {
  test(`a locked file that is merged is asked for by its name (${lang})`, async ({ page }) => {
    await open(page, lang, await fivePages());
    await drawn(page);
    await press(page, /^(Pages|الصفحات)$/);
    await merge(page, [
      { name: 'limits.pdf', bytes: await limited(312) },
      { name: 'first.pdf', bytes: await locked('one-1', 311) },
    ]);
    const dialog = page.getByTestId('password-modal');
    await expect(dialog).toContainText('first.pdf');
    await dialog.getByTestId('password-input').fill('wrong');
    await dialog.getByTestId('password-submit').click();
    await expect(dialog.getByTestId('password-error')).toBeVisible();

    // Given up: nothing is merged, and no fault is told.
    await dialog.getByTestId('password-cancel').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-testid="toast"][data-tone="problem"]')).toHaveCount(0);

    await merge(page, [{ name: 'first.pdf', bytes: await locked('one-1', 311) }]);
    await dialog.getByTestId('password-input').fill('one-1');
    await dialog.getByTestId('password-submit').click();
    await expect(page.getByTestId('toast')).toContainText(/Merged 1 PDF file|تم دمج ملف واحد/);
    expect(widths(await save(page))).toEqual([301, 302, 303, 304, 305, 311]);
  });

  test(`a merge says that a signature does not hold (${lang})`, async ({ page }) => {
    await open(page, lang, await fivePages());
    await drawn(page);
    await press(page, /^(Pages|الصفحات)$/);
    await merge(page, [{ name: 'contract.pdf', bytes: await signed(311) }]);
    await expect(page.getByTestId('toast')).toContainText(
      lang === 'ar' ? 'توقيع «contract.pdf» لا يبقى صالحاً' : 'The signature in “contract.pdf” does not hold'
    );
  });

  test(`extracted pages keep the order typed (${lang})`, async ({ page }) => {
    await open(page, lang, await fivePages());
    await drawn(page);
    const out = await extract(page, '3,1,2,1');
    expect(widths(out)).toEqual([303, 301, 302]);
    expect(out.getForm().getTextField('third').getText()).toBe('on page three');
  });

  test(`extracting from a locked file says that the new one has no password (${lang})`, async ({ page }) => {
    await open(page, lang, await locked('k-9', 320));
    await page.getByTestId('password-input').fill('k-9');
    await page.getByTestId('password-submit').click();
    await drawn(page);
    const out = await extract(page, '1');
    await expect(page.getByTestId('toast')).toContainText(
      lang === 'ar'
        ? 'الملف الجديد بلا كلمة مرور. لوضعها افتحه واختر «نسخة محمية بكلمة سر»'
        : 'The new file has no password. To set one, open it and use “Password-protected copy”'
    );
    expect(widths(out)).toEqual([320]);
  });
}
