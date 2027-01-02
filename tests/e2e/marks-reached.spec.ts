import { expect, test, type Page } from '@playwright/test';
import type { PdfAnnotation } from '../../src/types/pdf';
import { documentWith } from '../shared/textMarks';
import { makeSamplePdf } from './helpers';

const box: PdfAnnotation = {
  id: 'r1',
  pageNumber: 1,
  type: 'rect',
  color: '#1d4ed8',
  opacity: 1,
  strokeWidth: 3,
  fontSize: 16,
  createdAt: 1,
  x: 0.1,
  y: 0.2,
  width: 0.3,
  height: 0.1,
};

test('a text box is chosen by keyboard, moved with the arrows and taken away', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(1),
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
  await page
    .getByRole('button', { name: /Edit & Sign/ })
    .last()
    .click();
  await page.getByRole('button', { name: /Add Text/ }).click();
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  await page.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height / 3);
  await page.locator('[data-annotation-id] textarea').fill('Seen today');
  await page.mouse.click(sheet.x + 10, sheet.y + sheet.height - 10);

  const mark = page.getByRole('button', { name: 'Text, page 1: Seen today', exact: true });
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await expect(mark).toBeFocused();
  const box = () => page.locator('[data-annotation-id]').boundingBox();
  const before = (await box())!;
  await page.keyboard.press('Shift+ArrowRight');
  expect((await box())!.x).toBeGreaterThan(before.x + 5);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-annotation-id]')).toHaveCount(0);
});

async function openMarked(page: Page) {
  await page.addInitScript(() => localStorage.setItem('namat_lang', 'en'));
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'marked.pdf',
    mimeType: 'application/pdf',
    buffer: await documentWith([box]),
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

/** Where the mark stands on its page, whatever is scrolled. */
const place = (page: Page) =>
  page.locator('[data-annotation-id]').evaluate((e: HTMLElement) => `${e.offsetLeft},${e.offsetTop}`);

test('while reading, a mark is no stop for the keyboard and no key changes it', async ({ page }) => {
  await openMarked(page);
  await expect(page.getByRole('img', { name: 'Box, page 1', exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Box, page 1', exact: true })).toHaveCount(0);
  const stood = await place(page);
  // The steps that moved the first mark and took it away.
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  await page.mouse.click(sheet.x + sheet.width - 20, sheet.y + 20);
  for (const key of ['Tab', 'ArrowDown', 'ArrowDown', 'Delete']) await page.keyboard.press(key);
  await expect(page.locator('[data-annotation-id]')).toHaveCount(1);
  expect(await place(page)).toBe(stood);
});

test('a mark that only has the focus is not moved or taken away; the arrows go on scrolling', async ({
  page,
}) => {
  await openMarked(page);
  await page
    .getByRole('button', { name: /Edit & Sign/ })
    .last()
    .click();
  const mark = page.getByRole('button', { name: 'Box, page 1', exact: true });
  const shape = page.locator('[data-annotation-id]');
  await expect(mark).toHaveAccessibleDescription('Enter to choose, then arrows to move, Delete to remove');
  const onScreen = async () => (await shape.boundingBox())!.y;

  await mark.focus();
  const [stood, seen] = [await place(page), await onScreen()];
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(onScreen).toBeLessThan(seen - 20);
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await expect(shape).toHaveCount(1);
  expect(await place(page)).toBe(stood);

  // Chosen with Space, it is moved and taken away, and undo brings each back.
  await page.keyboard.press('Space');
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => place(page)).not.toBe(stood);
  await page.keyboard.press('Control+z');
  await expect.poll(() => place(page)).toBe(stood);
  await mark.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await expect(shape).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(shape).toHaveCount(1);

  // Escape lets go of the choice and leaves the focus.
  await mark.focus();
  await page.keyboard.press('Enter');
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(mark).toHaveAttribute('aria-pressed', 'false');
  await expect(mark).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(shape).toHaveCount(1);
});
