/**
 * The small pictures of the pages show what was put on the page, as the page does: marks and answers of a form. Only
 * the page concerned changes.
 */
import type { Locator, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { ANSWERS, SIGNATURE, signedForm } from '../shared/signedForm';
import { blackPicture, countPictures, inkIn, picturesMade } from '../shared/smallPictures';
import { button, drawn, expect, LANGS, openFiles, start, test, touch } from './helpers';

async function formOfThree() {
  const doc = await PDFDocument.create();
  const pages = [1, 2, 3].map(() => doc.addPage([595, 842]));
  doc.getForm().createTextField('answer').addToPage(pages[1], { x: 50, y: 300, width: 500, height: 200 });
  return Buffer.from(await doc.save());
}

/** How many pixels of a small picture are not white. */
const ink = (picture: Locator) =>
  picture.evaluate(async (el) => {
    const img = el as HTMLImageElement;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) < 200) dark++;
    return dark;
  });

const cards = (page: Page) => [1, 2, 3].map((n) => page.locator(`[data-page-card="${n}"] img`));

for (const lang of LANGS) {
  test(`the pages screen shows what was put on a page, for that page only (${lang})`, async ({ page }) => {
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'form.pdf', bytes: await formOfThree() }]);
    await drawn(page);
    const pages = () => button(page, 'الصفحات', 'Pages', lang).click();
    const back = () => button(page, 'تم', 'Done', lang).click();

    await pages();
    const [first, second, third] = cards(page);
    for (const one of [first, second, third]) await expect(one).toBeVisible();
    expect(await ink(first)).toBe(0);
    expect(await ink(second)).toBe(0);
    const untouched = await third.getAttribute('src');
    await back();

    await page.locator('[title$=": answer"] input, [title$=": answer"] textarea').fill('WWWWWWWW');
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'علامة صح', 'Check mark', lang).click();
    await button(page, 'تم', 'Done', lang).click();

    await pages();
    await expect(first).toHaveAttribute('data-edited', '');
    expect(await ink(first)).toBeGreaterThan(5);
    await expect(second).toHaveAttribute('data-edited', '');
    expect(await ink(second)).toBeGreaterThan(5);
    await expect(third).not.toHaveAttribute('data-edited', '');
    expect(await third.getAttribute('src')).toBe(untouched);
  });

  test(`the strip beside the page shows it too, and the dark page darkens it (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'form.pdf', bytes: await formOfThree() }]);
    await drawn(page);
    const strip = page.getByRole('navigation', { name: /^(Page pictures|صور الصفحات)$/ });
    const first = strip.locator('img').first();
    await expect(first).toBeVisible();
    expect(await ink(first)).toBe(0);
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'علامة صح', 'Check mark', lang).click();
    await expect(first).toHaveAttribute('data-edited', '');
    expect(await ink(first)).toBeGreaterThan(5);
    // Taken back, the picture is the page's own again.
    await button(page, 'تراجع', 'Undo', lang).click();
    await expect(first).not.toHaveAttribute('data-edited', '');

    await expect(first).not.toHaveClass(/\binvert\b/);
    await button(page, 'تم', 'Done', lang).click();
    await button(page, 'المزيد', 'More', lang).click();
    await page.getByRole('switch', { name: /^(Night paper|ورق ليلي)$/ }).click();
    await expect(first).toHaveClass(/\binvert\b/);
  });
}

const PAGE_ONE = '[data-page-card="1"] img';
const inkAt = async (page: Page, n: number, part: readonly [number, number, number, number]) =>
  inkIn(page.locator(`[data-page-card="${n}"] img`), part);

async function openSigned(page: Page) {
  await start(page, 'en');
  const bytes = await signedForm(await blackPicture(page));
  await openFiles(page, 'en', [{ name: 'signed.pdf', bytes }]);
  await drawn(page);
}

test('a signature and the answers of a form show on the pages screen, each on its page', async ({ page }) => {
  await openSigned(page);
  await button(page, 'Pages', 'Pages', 'en').click();
  await expect.poll(() => inkAt(page, 1, SIGNATURE)).toBeGreaterThan(50);
  for (const answer of ANSWERS) await expect.poll(() => inkAt(page, 2, answer)).toBeGreaterThan(3);
  await expect(page.locator('[data-page-card="3"] img')).not.toHaveAttribute('data-edited', '');
  // One picture for a screen reader as before: none of its own, named or not.
  await expect(page.locator('[data-page-card="1"]').getByRole('img')).toHaveCount(0);
  await expect(page.locator('[data-page-card="1"] img')).toHaveCount(1);
});

test('a turned and a moved page take what is on them along, also after undo', async ({ page }) => {
  await openSigned(page);
  await button(page, 'Pages', 'Pages', 'en').click();
  // The signature's part of the page as it is, and after a quarter turn to the right.
  const [left, top, right, bottom] = SIGNATURE;
  const turned = [1 - bottom, left, 1 - top, right] as const;
  const first = page.locator(PAGE_ONE);
  await expect.poll(() => inkAt(page, 1, SIGNATURE)).toBeGreaterThan(50);
  await page.getByRole('button', { name: /^Select/ }).click();
  await page.locator('[data-page-card="1"] button').click();
  await page.getByRole('button', { name: /^(Turn|Rotate) right/ }).click();
  await expect
    .poll(() => first.evaluate((el: HTMLImageElement) => el.naturalWidth > el.naturalHeight))
    .toBe(true);
  await expect.poll(() => inkAt(page, 1, turned)).toBeGreaterThan(50);
  expect(await inkAt(page, 1, [0.6, 0.05, 0.95, 0.3])).toBe(0);
  await button(page, 'Undo', 'Undo', 'en').click();
  await expect
    .poll(() => first.evaluate((el: HTMLImageElement) => el.naturalWidth < el.naturalHeight))
    .toBe(true);
  await expect.poll(() => inkAt(page, 1, SIGNATURE)).toBeGreaterThan(50);

  await page.getByRole('button', { name: /^(Move later|Later)/ }).click();
  await expect.poll(() => inkAt(page, 2, SIGNATURE)).toBeGreaterThan(50);
  await expect(first).toHaveAttribute('data-edited', ''); // the form is first now
  await expect.poll(() => inkAt(page, 1, ANSWERS[2])).toBeGreaterThan(3);
  expect(await inkAt(page, 1, SIGNATURE)).toBe(0);
  await button(page, 'Undo', 'Undo', 'en').click();
  await expect.poll(() => inkAt(page, 1, SIGNATURE)).toBeGreaterThan(50);
  await expect.poll(() => inkAt(page, 2, ANSWERS[2])).toBeGreaterThan(3);
});

test('only the changed page is painted, and not while somebody types or drags', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openSigned(page);
  const strip = page.getByRole('navigation', { name: 'Page pictures' }).locator('img');
  await expect(strip.nth(0)).toHaveAttribute('data-edited', '');
  await expect(strip.nth(1)).toHaveAttribute('data-edited', '');
  await expect(strip.nth(2)).toBeVisible();
  await expect.poll(() => inkIn(strip.nth(0), SIGNATURE)).toBeGreaterThan(50);
  await countPictures(page);
  const signed = await strip.nth(0).getAttribute('src');
  const filled = await strip.nth(1).getAttribute('src');

  const field = page.locator('[title$=": name"] input');
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await field.press('End');
  await field.pressSequentially('abcdefghij', { delay: 60 });
  expect(await picturesMade(page)).toBe(0);
  await expect.poll(() => strip.nth(1).getAttribute('src')).not.toBe(filled);
  expect(await picturesMade(page)).toBe(1);
  expect(await strip.nth(0).getAttribute('src')).toBe(signed);

  await button(page, 'Fill & sign', 'Fill & sign', 'en').click();
  await button(page, 'Select', 'Select', 'en').click();
  const mark = page.locator('[data-testid="reading-area"] [data-annotation-id]');
  await mark.scrollIntoViewIfNeeded();
  await countPictures(page);
  const at = (await mark.boundingBox())!;
  const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  const finger = await touch(page);
  await finger.send('touchStart', [from]);
  for (let i = 1; i <= 10; i++) {
    await finger.send('touchMove', [{ x: from.x + i * 12, y: from.y }]);
    await page.waitForTimeout(60); // a finger that goes on moving
  }
  expect(await picturesMade(page)).toBe(0);
  await finger.send('touchEnd', []);
  await expect.poll(() => strip.nth(0).getAttribute('src')).not.toBe(signed);
  expect(await picturesMade(page)).toBe(1);
});

test('the slideshow’s own pictures of the pages show it too', async ({ page }) => {
  await openSigned(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: /^(Slideshow|Presentation|Present)/ }).click();
  await button(page, 'Page pictures', 'Page pictures', 'en').click();
  const first = page.getByTestId('slideshow-controls').locator('li img').first();
  await expect.poll(() => inkIn(first, SIGNATURE)).toBeGreaterThan(50);
});
