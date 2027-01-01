import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { ANSWERS, SIGNATURE, signedForm } from '../shared/signedForm';
import { blackPicture, inkIn } from '../shared/smallPictures';
import { openPdf } from './helpers';

// The page list and the page grid show what was put on a page, as the page does.

async function formOfTwo() {
  const doc = await PDFDocument.create();
  const [first] = [1, 2].map(() => doc.addPage([595, 842]));
  doc.getForm().createTextField('answer').addToPage(first, { x: 50, y: 300, width: 500, height: 200 });
  return Buffer.from(await doc.save());
}

test('an answer typed into a form shows in the page list and the page grid, on its page only', async ({
  page,
}) => {
  await openPdf(page, await formOfTwo(), 'form.pdf', 2);
  await page.keyboard.press('F4');
  const listed = (n: number) => page.getByTestId(`thumbnail-page-${n}`).locator('img');
  if (!(await listed(1).isVisible())) await page.keyboard.press('F4');
  await expect(listed(2)).toBeVisible();
  const untouched = await listed(2).getAttribute('src');
  const before = await listed(1).getAttribute('src');
  await expect(listed(1)).not.toHaveAttribute('data-edited', '');

  await page.locator('main input, main textarea').first().fill('WWWWWWWW');
  await expect(listed(1)).toHaveAttribute('data-edited', '');
  expect(await listed(1).getAttribute('src')).not.toBe(before);
  expect(await listed(2).getAttribute('src')).toBe(untouched);

  // Emptied again, it is the page's own picture.
  await page.locator('main input, main textarea').first().fill('');
  await expect(listed(1)).not.toHaveAttribute('data-edited', '');
  await page.locator('main input, main textarea').first().fill('WWWWWWWW');
  await page.getByRole('button', { name: 'الصفحات' }).first().click();
  await expect(page.getByRole('img', { name: /1/ }).first()).toHaveAttribute('data-edited', '');
});

test('a signature and the answers of a form show in the page list, each on its page', async ({ page }) => {
  await page.goto('/');
  const bytes = await signedForm(await blackPicture(page));
  await openPdf(page, bytes, 'signed.pdf', 3);
  const listed = (n: number) => page.getByTestId(`thumbnail-page-${n}`).locator('img');
  if (!(await listed(1).isVisible())) await page.keyboard.press('F4');
  await expect.poll(() => inkIn(listed(1), SIGNATURE)).toBeGreaterThan(50);
  for (const answer of ANSWERS) await expect.poll(() => inkIn(listed(2), answer)).toBeGreaterThan(3);
  await expect(listed(3)).not.toHaveAttribute('data-edited', '');
});

test('the slideshow’s own pictures of the pages show it too', async ({ page }) => {
  await page.goto('/');
  const bytes = await signedForm(await blackPicture(page));
  await openPdf(page, bytes, 'signed.pdf', 3);
  await page
    .getByRole('button', { name: /عرض الشرائح|العرض التقديمي/ })
    .first()
    .click();
  await page
    .getByTestId('slideshow-controls')
    .getByRole('button', { name: /1 \/ 3/ })
    .click();
  const first = page.getByRole('img', { name: /1$/ }).last();
  await expect.poll(() => inkIn(first, SIGNATURE)).toBeGreaterThan(50);
});
