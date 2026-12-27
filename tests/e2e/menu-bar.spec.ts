import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('menu bar without a document: file menu creates a blank PDF', async ({ page }) => {
  await page.goto('/');
  const bar = page.getByTestId('app-menu-bar');
  // document-only menus are not offered yet
  await expect(bar.getByRole('button', { name: 'تعديل وتوقيع' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: /عرض الشرائح/ })).toHaveCount(0);

  await bar.getByRole('button', { name: 'ملف', exact: true }).click();
  const dropdown = bar.locator('div.absolute.z-50');
  await expect(dropdown).toHaveCount(1);
  await dropdown.getByRole('button', { name: 'إنشاء مستند PDF فارغ' }).click();
  await expect(page.getByText('مستند-جديد-فارغ.pdf').first()).toBeVisible();
  // the menu closes after choosing an entry
  await expect(dropdown).toHaveCount(0);
  // and now the document menus exist
  await expect(bar.getByRole('button', { name: 'تعديل وتوقيع' })).toBeVisible();
  await expect(bar.getByRole('button', { name: /عرض الشرائح/ })).toBeVisible();
});

test('menu bar with a document: view mode, close tab, one menu open at a time', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  const bar = page.getByTestId('app-menu-bar');

  await bar.getByRole('button', { name: 'ملف', exact: true }).click();
  await expect(page.getByRole('button', { name: /طباعة المستند/ })).toBeVisible();
  // opening another menu replaces the first one
  await bar.getByRole('button', { name: 'عرض وتصفح' }).click();
  await expect(page.getByRole('button', { name: /طباعة المستند/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'صفحة واحدة في الشاشة' }).click();
  await expect(page.getByText('1 / 3').first()).toBeVisible();
  // view mode "single page" renders one page frame instead of all three
  await expect(page.locator('main [data-page-number]')).toHaveCount(1);

  await bar.getByRole('button', { name: 'عرض وتصفح' }).click();
  await page.getByRole('button', { name: 'تمرير مستمر لجميع الصفحات' }).click();
  await expect(page.locator('main [data-page-number]')).toHaveCount(3);

  // clicking elsewhere closes an open menu
  await bar.getByRole('button', { name: 'ملف', exact: true }).click();
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await expect(page.getByRole('button', { name: /طباعة المستند/ })).toHaveCount(0);

  // File > Close current tab returns to the start screen
  await bar.getByRole('button', { name: 'ملف', exact: true }).click();
  await page.getByRole('button', { name: 'إغلاق التبويب الحالي' }).last().click();
  await expect(page.locator('main')).toHaveCount(0);
});

test('menu bar: edit menu picks a tool, language and theme switches', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = page.getByTestId('app-menu-bar');

  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await page.getByRole('button', { name: 'نص مباشر' }).click();
  await expect(page.getByText('💡').first()).toBeVisible(); // helper banner for the selected tool

  // theme
  const html = page.locator('html');
  await expect(html).not.toHaveClass(/dark/);
  await bar.getByTitle('المظهر الليلي / النهاري').click();
  await expect(html).toHaveClass(/dark/);

  // language
  await bar.getByRole('button', { name: 'English' }).click();
  await expect(bar.getByRole('button', { name: 'File', exact: true })).toBeVisible();
  await bar.getByRole('button', { name: 'العربية' }).click();
  await expect(bar.getByRole('button', { name: 'ملف', exact: true })).toBeVisible();
});

test('the brand button goes to the start page (recent files) even with a file open, and a tab returns to it', async ({
  page,
}) => {
  await openPdf(page, await makeSamplePdf(3));
  const header = page.getByText('الملفات المفتوحة مؤخراً', { exact: false }).first();
  await expect(header).toHaveCount(0);
  await page.getByTestId('brand-home').click();
  await expect(header).toBeVisible();
  // the About dialog is not what the brand button opens
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // clicking the open file's tab goes back to it
  await page.locator('[data-testid^="doc-tab-"] button').first().click();
  await expect(page.getByText('1 / 3').first()).toBeVisible();
  await expect(header).toHaveCount(0);
});

test('About shows the installed version, no history of older ones, and is not full height', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'حول البرنامج' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  const versions = (await dialog.innerText()).match(/\d+\.\d+\.\d+/g) ?? [];
  expect(new Set(versions)).toEqual(new Set([version]));
  const h = (await dialog.boundingBox())!.height;
  expect(h).toBeLessThanOrEqual(900 * 0.8 + 1);
});
