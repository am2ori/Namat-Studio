import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// Several documents open at once: each tab keeps its own page, edits and unsaved mark, whichever tab is
// shown, and closing tabs hands the screen to the right one.

const WATERMARK_INPUT = 'مثال: نسخة أصلية - سري للغاية';
const input = (page: Page) => page.locator('input[type=file][accept="application/pdf"]').first(); // the "open in a new tab" input
const pageBox = (page: Page) => page.locator('footer input[inputmode="numeric"]');
const tabLabel = (page: Page, name: string) => page.locator('div.cursor-pointer', { hasText: name });

const toolbar = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
// the bottom bar (page box) is only on the reading screen, the watermark field only on the tools screen
const goRead = (page: Page) => toolbar(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
const goTools = (page: Page) => toolbar(page).getByRole('button', { name: 'أدوات وحفظ' }).click();

async function openAnother(page: Page, name: string, pages: number) {
  await input(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: await makeSamplePdf(pages) });
  await expect(page.locator('footer')).toContainText(String(pages));
  await expect(tabLabel(page, name)).toBeVisible();
}

test('each tab keeps its own page, edits and unsaved mark', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 }); // the bottom bar is shown from this width
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });

  await openPdf(page, await makeSamplePdf(2), 'alpha.pdf', 2);
  const dots = page.getByTestId('unsaved-dot');

  // an edit on alpha
  await goTools(page);
  await page.locator('input[type=checkbox]').nth(0).check();
  await page.getByPlaceholder(WATERMARK_INPUT).fill('ALPHA');
  await expect(dots).toHaveCount(1);
  await goRead(page);

  // a second document: clean, with its own page count; alpha keeps its mark
  await openAnother(page, 'beta.pdf', 4);
  await expect(dots).toHaveCount(1);
  await expect(tabLabel(page, 'alpha.pdf').getByTestId('unsaved-dot')).toHaveCount(1);
  await expect(tabLabel(page, 'beta.pdf').getByTestId('unsaved-dot')).toHaveCount(0);

  // beta: go to page 3
  await pageBox(page).fill('3');
  await pageBox(page).press('Enter');
  await expect(pageBox(page)).toHaveValue('3');

  // back to alpha: its page count and its watermark text are there
  await tabLabel(page, 'alpha.pdf').click();
  await expect(page.locator('footer')).toContainText('2');
  await expect(pageBox(page)).toHaveValue('1');
  await goTools(page);
  await expect(page.getByPlaceholder(WATERMARK_INPUT)).toHaveValue('ALPHA');
  await goRead(page);

  // beta is back on the page it was left on, with an empty watermark field
  await tabLabel(page, 'beta.pdf').click();
  await expect(pageBox(page)).toHaveValue('3');
  await goTools(page);
  await expect(page.getByPlaceholder(WATERMARK_INPUT)).toHaveValue('');
  await goRead(page);

  // closing the tab on screen (clean: no question) shows alpha, still unsaved
  await tabLabel(page, 'beta.pdf').getByTitle('إغلاق التبويب الحالي').click();
  await expect(tabLabel(page, 'beta.pdf')).toHaveCount(0);
  await expect(page.locator('footer')).toContainText('2');
  await expect(dots).toHaveCount(1);
  await goTools(page);
  await expect(page.getByPlaceholder(WATERMARK_INPUT)).toHaveValue('ALPHA');
  await goRead(page);

  // closing the last one (unsaved: asks) returns to the start screen
  page.once('dialog', (d) => void d.accept());
  await tabLabel(page, 'alpha.pdf').getByTitle('إغلاق التبويب الحالي').click();
  await expect(page.locator('footer')).toHaveCount(0);
  await expect(page.getByTitle('إغلاق التبويب الحالي')).toHaveCount(0);

  expect(problems).toEqual([]);
});

test('closing a tab that is not on screen leaves the one on screen alone', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(2), 'first.pdf', 2);
  await openAnother(page, 'second.pdf', 5);
  await pageBox(page).fill('4');
  await pageBox(page).press('Enter');
  await expect(pageBox(page)).toHaveValue('4');

  await tabLabel(page, 'first.pdf').getByTitle('إغلاق التبويب الحالي').click();
  await expect(tabLabel(page, 'first.pdf')).toHaveCount(0);
  await expect(pageBox(page)).toHaveValue('4');
  await expect(page.locator('footer')).toContainText('من 5');
});

test('closing an unsaved tab that is not on screen asks, removes only it, and does not switch to it', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(2), 'draft.pdf', 2);
  await goTools(page);
  await page.locator('input[type=checkbox]').nth(0).check();
  await page.getByPlaceholder(WATERMARK_INPUT).fill('DRAFT');
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(1);
  await goRead(page);
  await openAnother(page, 'other.pdf', 5);

  let asked = '';
  page.once('dialog', (d) => {
    asked = d.message();
    void d.accept();
  });
  await tabLabel(page, 'draft.pdf').getByTitle('إغلاق التبويب الحالي').click();

  await expect(tabLabel(page, 'draft.pdf')).toHaveCount(0);
  expect(asked).toContain('draft.pdf');
  // the clicked tab was never shown: the one on screen is still the other file
  await expect(tabLabel(page, 'other.pdf')).toHaveCount(1);
  await expect(page.locator('footer')).toContainText('من 5');
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);
  await page.waitForTimeout(300); // a late switch to the closed tab would show up by now
  await expect(page.locator('footer')).toContainText('من 5');
  await expect(page.getByText('صفحة 5', { exact: true })).toBeVisible(); // its own page list, not the closed file's
  await expect(pageBox(page)).toHaveValue('1');
});

test('adding a blank page at the end takes you to that new page', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(3), 'three.pdf', 3);
  await toolbar(page).getByRole('button', { name: 'الصفحات' }).click();
  await page.getByRole('button', { name: 'صفحة فارغة' }).click();
  await goRead(page);
  await expect(page.locator('footer')).toContainText('4');
  await expect(pageBox(page)).toHaveValue('4');
});
