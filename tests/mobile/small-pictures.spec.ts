/**
 * The small pictures of the pages show what was put on the page, as the page does: marks and answers of a form. Only
 * the page concerned changes.
 */
import type { Locator, Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, openFiles, start, test, button } from './helpers';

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
