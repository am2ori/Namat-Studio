import { test, expect } from '@playwright/test';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

const WATERMARK_INPUT = 'مثال: نسخة أصلية - سري للغاية';

async function makeAnEdit(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
  await page.locator('input[type=checkbox]').nth(0).check(); // watermark on
  await page.getByPlaceholder(WATERMARK_INPUT).fill('DRAFT');
}

test.describe('unsaved changes are never lost silently', () => {
  test('a fresh file is clean, an edit marks the tab, saving clears the mark', async ({ page }) => {
    await installFakeSavePicker(page);
    await openPdf(page, await makeSamplePdf(3));
    const dot = page.getByTestId('unsaved-dot');
    await expect(dot).toHaveCount(0);

    await makeAnEdit(page);
    await expect(dot).toHaveCount(1);

    await page.getByRole('button', { name: 'حفظ فوق الملف الأصلي (Ctrl+S)' }).click();
    await expect.poll(async () => (await readSaves(page)).length).toBe(1);
    await expect(dot).toHaveCount(0);

    await page.getByPlaceholder(WATERMARK_INPUT).fill('DRAFT 2');
    await expect(dot).toHaveCount(1);
  });

  test('closing a tab with unsaved changes asks first, and cancelling keeps the tab', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(3));
    await makeAnEdit(page);

    await page.getByTitle('إغلاق التبويب الحالي').first().click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('unsaved-dot')).toHaveCount(1); // still open

    await page.getByTitle('إغلاق التبويب الحالي').first().click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-discard').click();
    await expect(page.getByTitle('إغلاق التبويب الحالي')).toHaveCount(0); // the tab is gone
  });

  test('"save and close" writes the file and then closes the tab', async ({ page }) => {
    await installFakeSavePicker(page);
    await openPdf(page, await makeSamplePdf(3));
    await makeAnEdit(page);
    await page.getByTitle('إغلاق التبويب الحالي').first().click();
    await page.getByTestId('confirm-save').click();
    await expect(page.getByTitle('إغلاق التبويب الحالي')).toHaveCount(0);
    expect(await readSaves(page)).toHaveLength(1);
  });

  test('closing a clean tab does not ask', async ({ page }) => {
    await openPdf(page, await makeSamplePdf(3));
    await page.getByTitle('إغلاق التبويب الحالي').first().click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTitle('إغلاق التبويب الحالي')).toHaveCount(0);
  });

  test('leaving the page asks for confirmation only while there are unsaved changes', async ({ page }) => {
    // Headless Chromium does not show the real "Leave site?" dialog, so check what the browser checks:
    // whether the page cancels a `beforeunload` event.
    const cancelsUnload = () =>
      page.evaluate(() => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });

    await openPdf(page, await makeSamplePdf(3));
    expect(await cancelsUnload()).toBe(false);
    await makeAnEdit(page);
    // the page starts guarding a moment after the edit (React commits it in a later pass), so wait for it
    await expect.poll(cancelsUnload).toBe(true);
  });
});

test('what is changed while a save is going on is not marked as saved', async ({ page }) => {
  // A disk that takes its time: the file is closed when the test says so.
  await page.addInitScript(() => {
    const w = window as unknown as { __writing?: () => void; showSaveFilePicker: () => Promise<unknown> };
    w.showSaveFilePicker = async () => ({
      name: 'sample.pdf',
      createWritable: async () => ({
        write: async () => {},
        close: () => new Promise<void>((resolve) => (w.__writing = resolve)),
      }),
    });
  });
  await openPdf(page, await makeSamplePdf(2), 'a.pdf', 2);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => '__writing' in window);
  await makeAnEdit(page); // a watermark, while the file is being written
  await page.evaluate(() => (window as unknown as { __writing: () => void }).__writing());
  await expect(page.getByTestId('toast')).toBeVisible();
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(1);
});
