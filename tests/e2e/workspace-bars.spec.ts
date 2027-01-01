import { test, expect, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { makeSamplePdf, openPdf } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

const toolbarOf = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

async function makeFormPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  doc.addPage([400, 300]);
  const field = doc.getForm().createTextField('fullName');
  field.setText('hello');
  field.addToPage(page, { x: 50, y: 200, width: 200, height: 24 });
  return Buffer.from(await doc.save());
}

test('search bar: finds the pages with the word, jumps to a page, closes', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  const search = page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...');
  await expect(search).toHaveCount(0);

  await toolbarOf(page).getByRole('button', { name: 'بحث' }).click();
  await expect(search).toBeVisible();

  // all three pages contain "Sample"; only page 2 contains "page 2"
  await search.fill('Sample');
  await expect(page.getByText('(3):')).toBeVisible();
  await expect(page.getByRole('button', { name: 'صفحة 3' })).toBeVisible();

  await search.fill('page 2');
  await expect(page.getByText('(1):')).toBeVisible();
  await expect(page.getByText('2 / 3').first()).toBeVisible(); // a search jumps to the first match

  await search.fill('Sample');
  await page.getByRole('button', { name: 'صفحة 3' }).click();
  await expect(page.getByText('3 / 3').first()).toBeVisible();

  await search.fill('nothing like this');
  await expect(page.getByText('(0):')).toBeVisible();

  // the close button is the last one inside the search bar
  const bar = page.locator('div.z-20.shrink-0', { has: search });
  await bar.locator('button:has(svg.lucide-x)').click();
  await expect(search).toHaveCount(0);
});

test('hint banner: shows while a tool is selected and Cancel returns to select', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);
  await expect(page.getByText('💡')).toHaveCount(0);

  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await bar.getByRole('button', { name: 'تظليل' }).click();
  const hint = page.getByText('💡');
  await expect(hint).toBeVisible();

  await page.getByRole('button', { name: 'إلغاء', exact: true }).click();
  await expect(hint).toHaveCount(0);
});

test('form banner: appears only for forms, highlight toggle, clear fields, lock hides clear', async ({
  page,
}) => {
  // a document without a form shows no banner
  await openPdf(page, await makeSamplePdf(2), 'plain.pdf', 2);
  await expect(page.getByText('نموذج تفاعلي')).toHaveCount(0);

  await openPdf(page, await makeFormPdf(), 'form.pdf', 2);
  await expect(page.getByText('نموذج تفاعلي')).toBeVisible();
  await expect(page.getByText('نموذج تفاعلي (1)')).toBeVisible();

  const highlight = page.getByRole('button', { name: /^تظليل الحقول/ });
  await expect(highlight).toHaveText('تظليل الحقول ✓'); // on by default
  await highlight.click();
  await expect(highlight).toHaveText('تظليل الحقول');
  await highlight.click();
  await expect(highlight).toHaveText('تظليل الحقول ✓');

  const field = page.locator('main input[type=text]').first();
  await expect(field).toHaveValue('hello');
  await page.getByRole('button', { name: 'تفريغ الحقول' }).click();
  await expect(field).toHaveValue('');

  // the banner is for reading / editing only
  const bar = toolbarOf(page);
  await bar.getByRole('button', { name: 'الصفحات' }).first().click();
  await expect(page.getByText('نموذج تفاعلي')).toHaveCount(0);
  await bar.getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('نموذج تفاعلي')).toBeVisible();

  // view-only lock keeps the banner but removes the destructive "clear" button
  await bar.getByTitle('حماية العرض').click();
  await expect(page.getByText('نموذج تفاعلي')).toBeVisible();
  await expect(page.getByRole('button', { name: 'تفريغ الحقول' })).toHaveCount(0);
});

test('a found word is not marked any more once the search is closed', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  await page.keyboard.press('Control+f');
  const bar = page
    .getByRole('searchbox')
    .or(page.getByPlaceholder(/بحث|ابحث/))
    .first();
  await bar.fill('Sample');
  const marked = page.locator('main mark');
  await expect(marked.first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(marked).toHaveCount(0);
});
