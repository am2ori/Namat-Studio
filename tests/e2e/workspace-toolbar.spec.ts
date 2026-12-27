import { test, expect } from '@playwright/test';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

// The contextual toolbar under the menu bar (mode pills, tools, slideshow / lock / open / save).
const toolbarOf = (page: import('@playwright/test').Page) =>
  page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

test('read mode: reading tools are shown, editing tools are not', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  const bar = toolbarOf(page);

  for (const name of [
    'تمرير مستمر',
    'صفحة 1',
    'صفحتان',
    'بحث',
    'نسخ النص',
    'تدوير',
    'طباعة',
    'كتابة بأي مكان',
  ]) {
    await expect(bar.getByRole('button', { name })).toBeVisible();
  }
  await expect(bar.getByRole('button', { name: 'تحديد' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: 'قلم حر' })).toHaveCount(0);

  // search button toggles the search bar
  const search = page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...');
  await expect(search).toHaveCount(0);
  await bar.getByRole('button', { name: 'بحث' }).click();
  await expect(search).toBeVisible();
  await bar.getByRole('button', { name: 'بحث' }).click();
  await expect(search).toHaveCount(0);

  // page layout pills change how many page frames exist
  await bar.getByRole('button', { name: 'صفحة 1' }).click();
  await expect(page.locator('main [data-page-number]')).toHaveCount(1);
  await bar.getByRole('button', { name: 'تمرير مستمر' }).click();
  await expect(page.locator('main [data-page-number]')).toHaveCount(3);

  // rotate marks the document as changed
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);
  await bar.getByRole('button', { name: 'تدوير' }).click();
  await expect(page.getByTestId('unsaved-dot')).toBeVisible();
});

test('edit mode: tools, quick insert and undo / redo', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  const bar = toolbarOf(page);

  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  for (const name of ['تحديد', 'نص مباشر', 'تظليل', 'قلم حر', 'ملاحظة']) {
    await expect(bar.getByRole('button', { name })).toBeVisible();
  }
  await expect(bar.getByRole('button', { name: 'نسخ النص' })).toHaveCount(0);

  const undo = bar.locator('button:has(svg.lucide-undo2)');
  const redo = bar.locator('button:has(svg.lucide-redo2)');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();

  await bar.getByRole('button', { name: '✓' }).click();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(redo).toBeDisabled();

  // picking a tool shows its hint
  await bar.getByRole('button', { name: 'تظليل' }).click();
  await expect(page.getByText('💡').first()).toBeVisible();
});

test('"type anywhere" jumps to the edit tab with the text tool', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);
  await bar.getByRole('button', { name: 'كتابة بأي مكان' }).click();
  await expect(bar.getByRole('button', { name: 'تحديد' })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'كتابة بأي مكان' })).toHaveCount(0);
});

test('view-only lock replaces the mode pills and hides editing', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);
  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await expect(bar.getByRole('button', { name: 'قلم حر' })).toBeVisible();

  await bar.getByTitle('حماية العرض').click();
  await expect(bar.getByText('وضع العرض فقط')).toBeVisible();
  await expect(bar.getByRole('button', { name: 'تعديل وتوقيع' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: 'قلم حر' })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: 'تدوير' })).toBeVisible(); // reading tools stay
  await expect(bar.getByRole('button', { name: 'كتابة بأي مكان' })).toHaveCount(0);

  await bar.getByTitle('وضع العرض فقط').click();
  await expect(bar.getByRole('button', { name: 'تعديل وتوقيع' })).toBeVisible();
  await expect(bar.getByText('وضع العرض فقط')).toHaveCount(0);
});

test('save split button: dropdown entries and overwrite', async ({ page }) => {
  await installFakeSavePicker(page);
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);

  await bar.getByTitle('خيارات الحفظ').click();
  const dropdown = bar.locator('div.absolute.z-50');
  await expect(dropdown.getByRole('button')).toHaveCount(5);
  await expect(dropdown.getByText('Ctrl+S', { exact: true })).toBeVisible();
  await expect(dropdown.getByText('Ctrl+Shift+S', { exact: true })).toBeVisible();

  // choosing an entry closes the dropdown and runs the action (save over the file)
  await dropdown.getByRole('button', { name: /حفظ فوق نفس الملف الأصلي/ }).click();
  await expect(dropdown).toHaveCount(0);
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);

  // the main half of the button saves directly
  await bar.getByTitle('حفظ فوق نفس الملف الأصلي').click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(2);
});

test('slideshow button opens the presentation and Escape closes it', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);
  await bar.getByTitle('بدء العرض التقديمي كشرائح (F5)').click();
  await expect(page.getByTitle('ملاءمة الشريحة')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTitle('ملاءمة الشريحة')).toHaveCount(0);
});

// Regression: with many tools (edit mode) the middle strip overflows on laptop-sized windows.
// Centering an overflowing flex row makes its first buttons unreachable (they are cut off on the
// side where scrolling cannot go), so every tool must stay clickable at these widths.
for (const width of [1100, 1280, 1366, 1440]) {
  test(`every edit tool can be clicked at ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
    const bar = toolbarOf(page);
    await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();

    const tools = bar.locator('div.overflow-x-auto button:not([disabled])');
    const count = await tools.count();
    expect(count).toBeGreaterThan(15);
    for (let i = 0; i < count; i++) {
      const tool = tools.nth(i);
      await tool.scrollIntoViewIfNeeded();
      // a trial click runs every actionability check (including "is something else on top of it")
      await tool.click({ trial: true, timeout: 2000 });
    }
  });
}
