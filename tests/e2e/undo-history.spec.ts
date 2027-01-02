import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// Undo / redo covers more than annotations: page operations, form values, dragging and typing.

const toolbarOf = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
const undoBtn = (page: Page) => toolbarOf(page).getByRole('button', { name: 'تراجع' });
const redoBtn = (page: Page) => toolbarOf(page).getByRole('button', { name: 'إعادة' });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('undo and redo bring a deleted page back and remove it again', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(3));
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
  await expect(undoBtn(page)).toBeDisabled();

  await page.getByTitle('حذف الصفحة').first().click();
  await expect(page.getByText('تم حذف الصفحة 1')).toBeVisible();
  await expect(undoBtn(page)).toBeEnabled();

  await undoBtn(page).click();
  await expect(redoBtn(page)).toBeEnabled();
  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('/ 3').first()).toBeVisible();

  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
  await redoBtn(page).click();
  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('/ 2').first()).toBeVisible();
});

test('Ctrl+Z also undoes a page operation, and undoing everything clears the unsaved dot', async ({
  page,
}) => {
  await openPdf(page, await makeSamplePdf(3));
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
  await page.getByTitle('تكرار الصفحة').first().click();
  await expect(page.getByTestId('unsaved-dot')).toBeVisible();

  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);
  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  await expect(page.getByText('/ 3').first()).toBeVisible();
});

test('dragging an annotation is one undo step that puts it back', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = toolbarOf(page);
  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await bar.getByRole('button', { name: '✓' }).click(); // quick insert: a check mark in the page centre

  const frame = page.locator('main [data-page-number="1"]');
  const box = frame.locator('div.group.absolute').first(); // the draggable container of the annotation
  await expect(frame.getByText('✓')).toHaveCount(1);
  const frameBox = (await frame.boundingBox())!;
  await page.mouse.click(frameBox.x + 6, frameBox.y + 6); // deselect: a selected text box is edited, not dragged
  const before = (await box.boundingBox())!;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + 140, before.y + before.height / 2 + 90, { steps: 15 });
  await page.mouse.up();
  const moved = (await box.boundingBox())!;
  expect(moved.x - before.x).toBeGreaterThan(100);

  await undoBtn(page).click(); // the drag
  const afterUndo = (await box.boundingBox())!;
  expect(Math.abs(afterUndo.x - before.x)).toBeLessThan(3);
  expect(Math.abs(afterUndo.y - before.y)).toBeLessThan(3);
  await expect(undoBtn(page)).toBeEnabled(); // the insert itself is still undoable

  await undoBtn(page).click();
  await expect(undoBtn(page)).toBeDisabled();
  await expect(frame.getByText('✓')).toHaveCount(0);
});

test('closing without saving keeps the file as saved, although its pages were changed since', async ({
  page,
}) => {
  await openPdf(page, await makeSamplePdf(3));
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
  await page.getByTitle('حذف الصفحة').first().click();
  await expect(page.getByText('تم حذف الصفحة 1')).toBeVisible();
  await page.getByTitle('إغلاق التبويب الحالي').first().click();
  await page.getByTestId('confirm-discard').click();
  await expect(page.getByTitle('إغلاق التبويب الحالي')).toHaveCount(0);

  await page.getByText('sample.pdf').first().click();
  // It opens in the view it was left in: the page grid, with all three pages again.
  await expect(page.getByRole('img', { name: 'صفحة 3' })).toBeVisible();
});
