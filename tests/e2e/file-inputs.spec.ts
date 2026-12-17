import { test, expect } from '@playwright/test';
import { makeSamplePdf } from './helpers';

// Where the browser has no native file dialog, "Open" and "Insert picture" use the page's hidden
// file inputs. They are reached from buttons and from Ctrl+O, and the chosen files end up in the app.

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test.beforeEach(async ({ page }) => {
  // a browser without showOpenFilePicker: the app falls back to <input type=file>
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  // the app is ready once the start screen is there (its keyboard listener is added by then)
  await expect(page.getByRole('button', { name: 'فتح ملف PDF من جهازك' })).toBeVisible();
});

test('the Open button on the start screen shows the file chooser and opens what is chosen', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'فتح ملف PDF من جهازك' }).first().click();
  const files = await chooser;
  expect(files.isMultiple()).toBe(true);
  await files.setFiles({ name: 'from-button.pdf', mimeType: 'application/pdf', buffer: await makeSamplePdf(2) });
  await expect(page.locator('div.cursor-pointer', { hasText: 'from-button.pdf' })).toBeVisible();
});

test('Ctrl+O shows the same file chooser', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  const files = await chooser;
  await files.setFiles({ name: 'from-shortcut.pdf', mimeType: 'application/pdf', buffer: await makeSamplePdf(1) });
  await expect(page.locator('div.cursor-pointer', { hasText: 'from-shortcut.pdf' })).toBeVisible();
});

test('dropping PDF files on the window opens each in its own tab', async ({ page }) => {
  const pdf = (await makeSamplePdf(1)).toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'dropped-1.pdf', { type: 'application/pdf' }));
    data.items.add(new File([bytes], 'dropped-2.pdf', { type: 'application/pdf' }));
    const target = document.querySelector('div.notranslate')!;
    target.dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }));
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, pdf);
  await expect(page.locator('div.cursor-pointer', { hasText: 'dropped-1.pdf' })).toBeVisible();
  await expect(page.locator('div.cursor-pointer', { hasText: 'dropped-2.pdf' })).toBeVisible();
});

test('"Picture" in the edit tab shows the picture chooser and places the picture on the page', async ({ page }) => {
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'pic.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(1),
  });
  const tab = page.locator('div.cursor-pointer', { hasText: 'pic.pdf' });
  await expect(tab).toBeVisible();
  await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByRole('button', { name: 'تعديل وتوقيع' }).click();

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'صورة' }).first().click();
  const files = await chooser;
  expect(files.isMultiple()).toBe(false);
  await files.setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG_1X1 });

  // one item on the page: the tab shows its count and the unsaved dot
  await expect(tab.getByText('1', { exact: true })).toBeVisible();
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(1);
});
