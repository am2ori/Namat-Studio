import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, readSaves } from './helpers';

// The built-in sample is an Arabic AcroForm (Arabic labels, an Arabic dropdown, RTL text fields):
// the reference document for "Arabic form data must survive reading, editing and saving".
const FULL_NAME = 'محمد بن عبدالله العتيبي';
const NOTES = 'ملاحظة: الرقم 12345 والبريد ahmed@example.com';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('Arabic AcroForm: fields are found, Arabic text round-trips exactly, saving draws it', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'فتح نموذج تفاعلي تجريبي' }).click();
  await expect(page.getByText('نموذج تفاعلي (6)')).toBeVisible();

  const main = page.locator('main');
  const textInputs = main.locator('input[type=text]');
  await expect(textInputs).toHaveCount(3);
  // Empty, the hint stands where Arabic begins.
  await expect(textInputs.nth(0)).toHaveCSS('direction', 'rtl');

  // Arabic and mixed Arabic / Latin / digits text is stored exactly as typed
  await textInputs.nth(0).fill(FULL_NAME);
  await expect(textInputs.nth(0)).toHaveValue(FULL_NAME);
  const notes = main.locator('textarea');
  await notes.first().fill(NOTES);
  await expect(notes.first()).toHaveValue(NOTES);

  // Arabic options in the dropdown
  const room = main.locator('select');
  await expect(room.locator('option')).toContainText([
    'قاعة القراءة',
    'قاعة الاجتماعات',
    'ركن الأطفال',
    'الحديقة',
  ]);
  await room.selectOption({ label: 'قاعة الاجتماعات' });
  await expect(room.locator('option:checked')).toHaveText('قاعة الاجتماعات');

  // Save a copy of the empty form first, then the filled one: the filled one must differ
  // (the values are drawn onto the page).
  const saveAs = async () => {
    await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByTitle('خيارات الحفظ').click();
    await page
      .getByRole('button', { name: /حفظ باسم في مكان جديد/ })
      .last()
      .click();
  };
  await page.getByRole('button', { name: 'تفريغ الحقول' }).click();
  await expect(textInputs.nth(0)).toHaveValue('');
  await saveAs();
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);

  await textInputs.nth(0).fill(FULL_NAME);
  await notes.first().fill(NOTES);
  await saveAs();
  await expect.poll(async () => (await readSaves(page)).length).toBe(2);

  const [empty, filled] = await readSaves(page);
  for (const bytes of [empty, filled]) {
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  }
  expect(filled.length).toBeGreaterThan(empty.length);
});

test('the sample form speaks the language of the interface', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open Sample Interactive Form' }).click();
  await expect(page.locator('main select option')).toContainText([
    'Reading room',
    'Meeting room',
    'Children’s corner',
    'Garden',
  ]);
});
