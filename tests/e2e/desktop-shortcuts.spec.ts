import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf } from './helpers';
import { pressArabic, startDesktop } from './fakeDesktop';

const FILE = '/docs/report.pdf';
const OTHER = '/docs/other.pdf';

/** Presses Ctrl (and Shift) with a letter on the given keyboard. */
type Press = (letter: string, options?: { shift?: boolean }) => Promise<void>;
const KEYBOARDS: [string, (page: Page) => Press][] = [
  ['Arabic', (page) => (letter, options) => pressArabic(page, letter, options)],
  [
    'English',
    (page) => (letter, options) => page.keyboard.press(`Control+${options?.shift ? 'Shift+' : ''}${letter}`),
  ],
];

const tabs = (page: Page) => page.locator('[data-testid^="doc-tab-"]');
const pageShown = (page: Page, text: string) => expect(page.getByText(text).first()).toBeVisible();

/** Fails later when the page was reloaded in between. */
async function markPage(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => ((window as unknown as { __alive: boolean }).__alive = true));
  return async () => {
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __alive?: boolean }).__alive)).toBe(true);
  };
}

for (const [keyboard, pressOn] of KEYBOARDS) {
  test.describe(`Ctrl shortcuts of the desktop app on an ${keyboard} keyboard`, () => {
    test('open, new, save, save as', async ({ page }) => {
      const press = pressOn(page);
      const desktop = await startDesktop(
        page,
        { [FILE]: await makeSamplePdf(3), [OTHER]: await makeSamplePdf(2) },
        []
      );
      desktop.picks = [FILE];
      await press('O');
      await pageShown(page, '1 / 3');

      await press('S');
      await expect.poll(() => desktop.count('save_pdf_overwrite')).toBe(1);
      await expect(page.getByTestId('toast')).toContainText('report.pdf');
      expect(desktop.count('save_file_as')).toBe(0);

      desktop.saveTo = () => '/docs/copy.pdf';
      await press('S', { shift: true });
      await expect.poll(() => desktop.disk.has('/docs/copy.pdf')).toBe(true);
      await expect(tabs(page).first()).toContainText('copy.pdf');

      await press('N');
      await expect(tabs(page)).toHaveCount(2);
      await expect(tabs(page).last()).toContainText('مستند-جديد-فارغ.pdf');
    });

    test('find, next result, undo, redo, close', async ({ page }) => {
      const press = pressOn(page);
      await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
      await pageShown(page, '1 / 3');

      await press('F');
      const search = page.getByPlaceholder(/ابحث/);
      await expect(search).toBeFocused();
      await search.fill('Sample');
      const counter = page.getByTestId('search-counter');
      await expect(counter).toContainText('1');
      const first = await counter.innerText();
      await press('G');
      await expect(counter).not.toHaveText(first);
      await press('G', { shift: true });
      await expect(counter).toHaveText(first);
      await search.press('Escape');

      await page.getByTitle('تعديل وتوقيع').click();
      await page.getByRole('button', { name: '✓', exact: true }).click();
      const mark = page.locator('[data-annotation-id]');
      await expect(mark).toHaveCount(1);
      await press('Z'); // also while the cursor is still in the new mark's own box
      await expect(mark).toHaveCount(0);
      await press('Y');
      await expect(mark).toHaveCount(1);
      await press('Z');
      await press('Z', { shift: true });
      await expect(mark).toHaveCount(1);
      await press('Z');

      await press('W');
      await expect(tabs(page)).toHaveCount(0);
    });

    test('nothing reaches the web view: no reload, no search bar of its own', async ({ page }) => {
      const press = pressOn(page);
      await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
      await pageShown(page, '1 / 3');
      const stillAlive = await markPage(page);
      await press('R');
      await press('R', { shift: true });
      await stillAlive();

      // the start page over the open document
      await page.getByTestId('brand-home').click();
      await expect(page.getByText('فتح ملف PDF من جهازك').first()).toBeVisible();
      await press('R');
      await page.keyboard.press('F5');
      await stillAlive();
    });
  });
}

test('the start page over an open file: shortcuts leave the hidden file alone', async ({ page }) => {
  const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
  await pageShown(page, '1 / 3');
  await page.getByTestId('brand-home').click();
  const home = page.getByText('فتح ملف PDF من جهازك').first();
  await expect(home).toBeVisible();

  for (const letter of ['S', 'W', 'P', 'F']) await page.keyboard.press(`Control+${letter}`);
  await page.keyboard.press('Control+Shift+S');
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(400);
  expect(desktop.count('save_pdf_overwrite')).toBe(0);
  expect(desktop.count('save_file_as')).toBe(0);
  expect(desktop.count('print_window')).toBe(0);
  await expect(tabs(page)).toHaveCount(1);
  await expect(home).toBeVisible();

  await page.keyboard.press('Control+Tab'); // back to the file, where it was
  await pageShown(page, '1 / 3');

  await page.getByTestId('brand-home').click();
  await page.keyboard.press('Control+n'); // a new file leaves the start page too
  await expect(tabs(page)).toHaveCount(2);
  await expect(home).toHaveCount(0);
});

test('an open dialog keeps shortcuts away from the document behind it', async ({ page }) => {
  const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
  await pageShown(page, '1 / 3');
  await page.getByRole('button', { name: 'حول البرنامج' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  for (const key of ['Control+s', 'Control+w', 'Control+o', 'F5']) await page.keyboard.press(key);
  await page.waitForTimeout(300);
  expect(desktop.count('save_pdf_overwrite')).toBe(0);
  expect(desktop.count('open_pdf_files')).toBe(0);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(tabs(page)).toHaveCount(1);
});

test('the slideshow keys work on an Arabic keyboard, and one Escape ends it', async ({ page }) => {
  await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
  await pageShown(page, '1 / 3');
  await page.keyboard.press('F5');
  const slide = page.getByText('الشريحة 1 / 3');
  await expect(slide).toBeVisible();

  const black = page.getByText('اضغط في أي مكان أو اضغط زر B للعودة للشريحة');
  await pressArabic(page, 'B', { ctrl: false });
  await expect(black).toBeVisible();
  await pressArabic(page, 'B', { ctrl: false });
  await expect(black).toHaveCount(0);

  const laser = page.getByRole('button', { name: 'مؤشر ليزر' });
  const pen = page.getByRole('button', { name: 'قلم شرح مؤقت' });
  await expect(laser).toHaveClass(/bg-red-600/);
  await pressArabic(page, 'L', { ctrl: false });
  await expect(laser).not.toHaveClass(/bg-red-600/);
  await pressArabic(page, 'P', { ctrl: false });
  await expect(pen).toHaveClass(/bg-amber-500/);
  await pressArabic(page, 'P'); // Ctrl+P is not the pen
  await expect(pen).toHaveClass(/bg-amber-500/);

  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('الشريحة 2 / 3')).toBeVisible();

  await page.evaluate(() => document.exitFullscreen()); // what the browser does with Escape in fullscreen
  await expect(page.getByText('الشريحة 2 / 3')).toHaveCount(0);
});

test('on Linux the window fills the screen, not the page, and Escape leaves it as everywhere', async ({
  page,
}) => {
  const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) }, [FILE], { linux: true });
  await pageShown(page, '1 / 3');
  const windowIsFull = () => desktop.last('set_fullscreen')?.args?.full ?? false;
  const pageIsFull = () => page.evaluate(() => Boolean(document.fullscreenElement));

  await page.keyboard.press('F11');
  await expect.poll(windowIsFull).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(windowIsFull).toBe(false);

  await page.keyboard.press('F5');
  await expect(page.getByText('الشريحة 1 / 3')).toBeVisible();
  await expect.poll(windowIsFull).toBe(true);
  expect(await pageIsFull()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.getByText('الشريحة 1 / 3')).toHaveCount(0);
  await expect.poll(windowIsFull).toBe(false);
  expect(desktop.count('set_fullscreen')).toBe(4);
});
