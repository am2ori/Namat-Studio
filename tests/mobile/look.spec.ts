/** How it looks where a rule is meant: the name, the page number, saving, sheets, low windows, small handles. */
import type { Page } from '@playwright/test';
import { button, expect, inArea, openSample, start, test } from './helpers';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

test('the name has the room, without its ending; the arrow only with several documents', async ({
  page,
  samples,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await start(page, 'en');
  await openSample(page, 'en', samples, 'Minutes of May.pdf');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title.getByTestId('document-name')).toHaveText('Minutes of May');
  expect(await title.locator('[data-may-shorten]').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true
  );
  await expect(title.locator('svg')).toHaveCount(0);
  await openSample(page, 'en', samples, 'Second.pdf');
  await expect(title.locator('svg')).toHaveCount(1);
});

test('the page number fades while nothing scrolls and can still be reached', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  const chip = page.getByTestId('page-chip');
  await expect(chip).toHaveCSS('opacity', '0');
  await page.getByTestId('reading-area').evaluate((e) => e.scrollBy(0, 200));
  await expect(chip).toHaveCSS('opacity', '1');
  await expect(chip).toHaveCSS('opacity', '0');
  await chip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Go to page' })).toBeVisible();
});

test('Save shows whether there is something to save; same names are not mixed up', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  await openSample(page, 'en', samples, 'same.pdf');
  const save = page.getByRole('button', { name: /^Save/ });
  const background = () => save.evaluate((e) => getComputedStyle(e).backgroundColor);
  const clean = await background();
  await openSample(page, 'en', { ...samples, en: samples.ar }, 'same.pdf');
  await expect(page.getByTestId('document-count')).toHaveText('2');
  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Done');
  await expect.poll(background).not.toBe(clean);
  await press(page, 'Back to files');
  await expect(page.locator('main li')).toHaveCount(2);
  await expect(page.locator('main li').filter({ hasText: 'Unsaved changes' })).toHaveCount(1);
});

test('the empty start says how files get here', async ({ page }) => {
  await start(page, 'en');
  await expect(page.locator('main')).toContainText('“Open with” or “Share”');
});

test('a sheet over a sheet shades once, and its parts share their edges', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await press(page, 'Tools');
  await press(page, 'Watermark');
  const shades = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('[data-sheet]')].filter(
          (s) => getComputedStyle(s.parentElement!).backgroundColor !== 'rgba(0, 0, 0, 0)'
        ).length
    );
  await expect(page.locator('[data-sheet="watermark"]')).toBeVisible();
  expect(await shades()).toBe(1);
  // Words of switches, the field, the sliders: one line at the start, one at the end.
  const edges = await page
    .locator('[data-sheet="watermark"]')
    .evaluate((sheet) =>
      [...sheet.querySelectorAll<HTMLElement>('[role="switch"] > span:first-child, input, label')].map((e) =>
        Math.round(e.getBoundingClientRect().left)
      )
    );
  expect(new Set(edges).size, edges.join()).toBe(1);
});

test('the corner of a mark is small to see and large to press; size buttons say what they change', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await press(page, 'Comment');
  await press(page, 'Box');
  const a = await inArea(page, 0.3, 0.3);
  const b = await inArea(page, 0.7, 0.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  const handle = page.locator('[data-annotation-id] > .touch-none');
  expect((await handle.boundingBox())!.width).toBeGreaterThanOrEqual(48);
  expect((await handle.locator('span').boundingBox())!.width).toBeLessThanOrEqual(21);
});

for (const lang of ['ar', 'en'] as const)
  test(`the tools stand in two rows of the same length, one below the other (${lang})`, async ({
    page,
    samples,
  }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    for (const [ar, en, count] of [
      ['تعليق', 'Comment', 10],
      ['توقيع وتعبئة', 'Fill & sign', 8],
    ] as const) {
      await button(page, ar, en, lang).click();
      const tools = page
        .getByRole('toolbar', { name: lang === 'ar' ? 'أدوات التعديل' : 'Editing tools' })
        .getByRole('button');
      await expect(tools).toHaveCount(count);
      for (const width of [360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        const boxes = await tools.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON()));
        const half = count / 2;
        for (let i = 0; i < half; i++) {
          expect(boxes[i].y).toBe(boxes[0].y);
          expect(boxes[i + half].y).toBe(boxes[0].bottom + 8);
          expect(Math.abs(boxes[i].x - boxes[i + half].x), `${en}, ${width}: tool ${i}`).toBeLessThan(6);
        }
      }
      await page.setViewportSize({ width: 768, height: 1024 });
      const rows = await tools.evaluateAll(
        (all) => new Set(all.map((e) => e.getBoundingClientRect().y)).size
      );
      expect(rows).toBe(1);
      await button(page, 'تم', 'Done', lang).click();
    }
  });

test('on a phone on its side the tools stand beside the page', async ({ page, samples }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await start(page, 'ar');
  await openSample(page, 'ar', samples);
  const room = async () => (await box(page, '[data-testid="reading-area"]')).height;
  expect(await room()).toBeGreaterThan(300);
  await button(page, 'تعليق', 'Comment', 'ar').click();
  expect(await room()).toBeGreaterThan(300);
});

test('on a phone on its side a sheet stands beside the page', async ({ page, samples }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await press(page, 'Tools');
  await press(page, 'Watermark');
  await press(page, 'CONFIDENTIAL');
  const sheet = await box(page, '[data-sheet="watermark"]');
  const area = await box(page, '[data-testid="reading-area"]');
  expect(area.width).toBeGreaterThan(300);
  expect(area.height).toBeGreaterThan(300);
  expect(sheet.x >= area.x + area.width || sheet.x + sheet.width <= area.x).toBe(true);
  await expect(page.locator('[data-page-number="1"]')).toContainText('CONFIDENTIAL');
});

for (const lang of ['en', 'ar'] as const) {
  test(`the names of the bar are said with their commas, no space before them (${lang})`, async ({
    page,
    samples,
  }) => {
    await start(page, lang);
    await openSample(page, lang, samples, 'fixture.pdf');
    const comma = lang === 'ar' ? '،' : ',';
    const heading = page.getByRole('heading', { level: 1 }).getByRole('button');
    await expect(heading).toHaveAccessibleName(
      lang === 'ar'
        ? `fixture${comma} لا تعديلات للحفظ${comma} المستندات المفتوحة`
        : `fixture${comma} Nothing to save${comma} open documents`
    );
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'علامة صح', 'Check mark', lang).click();
    await button(page, 'تم', 'Done', lang).click();
    await expect(page.getByRole('button', { name: lang === 'ar' ? /^حفظ/ : /^Save/ })).toHaveAccessibleName(
      lang === 'ar' ? 'حفظ، تعديلات غير محفوظة' : 'Save, Unsaved changes'
    );
  });
}
