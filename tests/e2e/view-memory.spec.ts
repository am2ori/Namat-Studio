import { test, expect, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { openPdf } from './helpers';

/** A portrait A4 file: tall enough that "fit page" is clearly smaller than "fit width". */
async function makePortraitPdf(pages = 3): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
}

const footer = (page: Page) => page.locator('footer');
const fitWidthButton = (page: Page) => footer(page).locator('button[title="ملاءمة عرض الشاشة"]');
const fitPageButton = (page: Page) => footer(page).getByRole('button', { name: 'ملاءمة الصفحة كاملة' });
const zoomPercent = async (page: Page) => parseInt(await fitWidthButton(page).innerText(), 10);

async function chooseLayout(page: Page, label: string) {
  await page.getByRole('navigation').getByRole('button', { name: 'عرض وتصفح' }).click();
  await page.getByRole('button', { name: label }).click();
}

/** The page and the reading area as rectangles, to prove what is visible. */
async function pageAndArea(page: Page) {
  return page.evaluate(() => {
    const area = document.querySelector('main')!.getBoundingClientRect();
    const sheet = document.querySelector('main [data-page-number="1"]')!.getBoundingClientRect();
    return {
      area: { top: area.top, bottom: area.bottom, left: area.left, right: area.right },
      sheet: { top: sheet.top, bottom: sheet.bottom, left: sheet.left, right: sheet.right },
    };
  });
}

test('fit page shows the whole page; fit width fills the width again', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makePortraitPdf());

  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'true');
  const widthPercent = await zoomPercent(page);
  // fit width on a wide screen is taller than the reading area: the page does not fit
  const before = await pageAndArea(page);
  expect(before.sheet.bottom - before.sheet.top).toBeGreaterThan(before.area.bottom - before.area.top);

  await fitPageButton(page).click();
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => zoomPercent(page)).toBeLessThan(widthPercent);

  await expect
    .poll(async () => {
      const { area, sheet } = await pageAndArea(page);
      return (
        sheet.top >= area.top - 1 &&
        sheet.bottom <= area.bottom + 1 &&
        sheet.left >= area.left - 1 &&
        sheet.right <= area.right + 1
      );
    })
    .toBe(true);

  await fitWidthButton(page).click();
  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => zoomPercent(page)).toBe(widthPercent);
});

test('fit page follows the window height', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makePortraitPdf());
  await fitPageButton(page).click();
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');
  const atTall = await zoomPercent(page);

  await page.setViewportSize({ width: 1400, height: 640 });
  await expect.poll(() => zoomPercent(page)).toBeLessThan(atTall);
  const { area, sheet } = await pageAndArea(page);
  expect(sheet.bottom).toBeLessThanOrEqual(area.bottom + 1);
});

test('the View menu and the right-click menu can fit the page too', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makePortraitPdf());

  await page.getByRole('navigation').getByRole('button', { name: 'عرض وتصفح' }).click();
  await page.getByRole('button', { name: 'ملاءمة الصفحة كاملة' }).first().click();
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('navigation').getByRole('button', { name: 'عرض وتصفح' }).click();
  await page
    .getByRole('button', { name: /ملاءمة عرض الشاشة/ })
    .first()
    .click();
  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'true');

  await page.locator('main [data-page-number="1"]').click({ button: 'right', position: { x: 60, y: 60 } });
  await page.getByRole('menuitem', { name: 'ملاءمة الصفحة كاملة' }).click();
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');
});

test('each file remembers its own layout and zoom, also after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makePortraitPdf(), 'alpha.pdf');

  // alpha: one page at a time, zoomed in by hand
  await chooseLayout(page, 'صفحة واحدة في الشاشة');
  await expect(page.locator('main [data-page-number]')).toHaveCount(1);
  await page.getByTitle('تكبير').click();
  await page.getByTitle('تكبير').click();
  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'false');
  const alphaPercent = await zoomPercent(page);
  await page.waitForTimeout(700); // the view is saved a moment after it changes

  // beta: a new file starts fitted to the width, in the layout in use; then it gets its own view
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'beta.pdf',
    mimeType: 'application/pdf',
    buffer: await makePortraitPdf(2),
  });
  await expect(page.getByText('1 / 2').first()).toBeVisible();
  await expect(fitWidthButton(page)).toHaveAttribute('aria-pressed', 'true');
  await chooseLayout(page, 'تمرير مستمر لجميع الصفحات');
  await expect(page.locator('main [data-page-number]')).toHaveCount(2);
  await fitPageButton(page).click();
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(700);

  // switching tabs brings back each file's own view
  await page.getByText('alpha.pdf').first().click();
  await expect(page.locator('main [data-page-number]')).toHaveCount(1);
  await expect.poll(() => zoomPercent(page)).toBe(alphaPercent);
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'false');
  await page.getByText('beta.pdf').first().click();
  await expect(page.locator('main [data-page-number]')).toHaveCount(2);
  await expect(fitPageButton(page)).toHaveAttribute('aria-pressed', 'true');

  // and after a reload, reopening from the start screen
  await page.waitForTimeout(1800); // the "recent files" entry is written ~1.2 s after opening
  await page.reload();
  await page.getByText('alpha.pdf').first().click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(page.locator('main [data-page-number]')).toHaveCount(1);
  await expect.poll(() => zoomPercent(page)).toBe(alphaPercent);
});
