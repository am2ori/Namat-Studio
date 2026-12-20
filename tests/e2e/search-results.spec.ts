import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { openPdf } from './helpers';

/** Page 1: "alpha" twice, page 2: nothing, page 3: "alpha" once, page 4: "alpha" three times. */
async function makeSearchPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const lines = [
    ['alpha one and alpha two'],
    ['nothing to find here'],
    ['the only alpha is here'],
    ['alpha alpha alpha'],
  ];
  for (const [text] of lines) {
    const page = doc.addPage([420, 300]);
    page.drawText(text, { x: 30, y: 150, size: 14, font });
  }
  return Buffer.from(await doc.save());
}

const searchInput = (page: Page) =>
  page.locator('input[aria-label="بحث داخل المستند"], input[aria-label="Search document"]');
const panel = (page: Page) => page.locator('#search-results-panel');
const listToggle = (page: Page) => page.getByRole('button', { name: 'قائمة النتائج' });

/** Samples the list on a grid and counts the points where something else is drawn over it. */
function pointsCoveredByPage(page: Page): Promise<number> {
  return page.evaluate(() => {
    // the page badge and some layers ignore the pointer: let them be hit so that what is drawn on top is found
    const style = document.createElement('style');
    style.textContent = 'main * { pointer-events: auto !important; }';
    document.head.appendChild(style);
    const box = document.querySelector('#search-results-panel')!;
    const r = box.getBoundingClientRect();
    let hidden = 0;
    for (let row = 1; row <= 19; row++) {
      for (let col = 1; col <= 19; col++) {
        const el = document.elementFromPoint(r.left + (r.width * col) / 20, r.top + (r.height * row) / 20);
        if (el && !box.contains(el)) hidden++;
      }
    }
    style.remove();
    return hidden;
  });
}

async function openSearch(page: Page, query: string) {
  await page.getByTestId('app-menu-bar').waitFor();
  await page.keyboard.press('Control+f');
  await expect(searchInput(page)).toBeVisible();
  await searchInput(page).fill(query);
}

test('results list: every hit with its text, page and a count; a click jumps to it', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 700 }); // the page and its badge reach under the list here
  await openPdf(page, await makeSearchPdf(), 'search.pdf', 4);
  await openSearch(page, 'alpha');

  // the list is closed until it is asked for
  await expect(panel(page)).toHaveCount(0);
  await listToggle(page).click();
  await expect(panel(page)).toBeVisible();

  // 6 hits on 3 pages, counted as the Arabic language says it
  await expect(page.getByTestId('search-summary')).toContainText('6 نتائج في 3 صفحات');
  const items = panel(page).locator('li button');
  await expect(items).toHaveCount(6);
  await expect(panel(page).locator('mark')).toHaveCount(6);
  await expect(panel(page).locator('mark').first()).toHaveText('alpha');
  // grouped by page, in page order; the page without a hit is not there
  await expect(panel(page).getByText('صفحة 1', { exact: true })).toBeVisible();
  await expect(panel(page).getByText('صفحة 2', { exact: true })).toHaveCount(0);
  await expect(panel(page).getByText('صفحة 3', { exact: true })).toBeVisible();
  await expect(panel(page).getByText('صفحة 4', { exact: true })).toBeVisible();

  expect(await pointsCoveredByPage(page)).toBe(0);

  // the first hit is the active one and the document is on its page
  await expect(items.nth(0)).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('1 / 4').first()).toBeVisible();

  // clicking the hit on page 3 jumps there and makes it the active one (4th of 6)
  await items.nth(3).click();
  await expect(items.nth(3)).toHaveAttribute('aria-current', 'true');
  await expect(items.nth(0)).not.toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('3 / 4').first()).toBeVisible();
  await expect(page.getByTestId('search-counter')).toHaveText('4 من 6');
  // still nothing from the page (its floating page badge, the annotations) is drawn over the list
  await expect.poll(() => pointsCoveredByPage(page)).toBe(0);

  // Enter in the box moves the active result in the list as well
  await searchInput(page).press('Enter');
  await expect(items.nth(4)).toHaveAttribute('aria-current', 'true');
  await expect(page.getByText('4 / 4').first()).toBeVisible();
});

test('results list: follows the query, says when nothing is found, closes with Escape', async ({ page }) => {
  await openPdf(page, await makeSearchPdf(), 'search.pdf', 4);
  await openSearch(page, 'alpha');
  await listToggle(page).click();
  await expect(panel(page).locator('li button')).toHaveCount(6);

  await searchInput(page).fill('only');
  await expect(page.getByTestId('search-summary')).toContainText('نتيجة واحدة في صفحة واحدة');
  await expect(panel(page).locator('li button')).toHaveCount(1);

  // no hits: no list, and the counter says 0
  await searchInput(page).fill('zzzz');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId('search-counter')).toHaveText('0');

  // Escape inside the list closes the list only; the search bar stays
  await searchInput(page).fill('alpha');
  await expect(panel(page)).toBeVisible();
  await panel(page).locator('li button').nth(1).focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(searchInput(page)).toBeVisible();
  await expect(searchInput(page)).toBeFocused();
});

test('results list in English: wording, and a long list shows more on request', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 3; i++) {
    const p = doc.addPage([420, 300]);
    // 9 lines x 10 words = 90 hits per page -> 270 in all, more than the 200 shown first
    for (let line = 0; line < 9; line++) {
      p.drawText('beta '.repeat(10).trim(), { x: 20, y: 270 - line * 14, size: 9, font });
    }
  }
  await openPdf(page, Buffer.from(await doc.save()), 'many.pdf', 3);
  await page.getByRole('button', { name: 'English' }).click();
  await openSearch(page, 'beta');
  await page.getByRole('button', { name: 'Results list' }).click();

  await expect(page.getByTestId('search-summary')).toHaveText('270 results on 3 pages');
  await expect(panel(page).locator('li button')).toHaveCount(200);
  await page.getByRole('button', { name: /Show more \(200 of 270\)/ }).click();
  await expect(panel(page).locator('li button')).toHaveCount(270);
  await expect(page.getByRole('button', { name: /Show more/ })).toHaveCount(0);
});
