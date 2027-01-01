/** The on-screen keyboard of Android makes the window lower: the layout stays what it was. */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, start, test, type Lang } from './helpers';

const toolBar = (page: Page) => page.getByRole('navigation', { name: /^(Editing tools|أدوات التعديل)$/ });
const pictures = (page: Page) => page.getByRole('navigation', { name: /^(Page pictures|صور الصفحات)$/ });
const searchBox = (page: Page) => page.locator('input[type=search], input[enterkeyhint=search]');

/** A bar across the bottom, not a column at the side. */
async function atBottom(page: Page) {
  await expect(toolBar(page)).toBeVisible();
  await expect
    .poll(async () => {
      const bar = (await toolBar(page).boundingBox())!;
      const window = page.viewportSize()!;
      return bar.width === window.width && Math.round(bar.y + bar.height) === window.height;
    })
    .toBe(true);
}

async function atSide(page: Page) {
  await expect
    .poll(async () => {
      const bar = await toolBar(page).boundingBox();
      return bar ? bar.width < 200 && bar.height > bar.width : false;
    })
    .toBe(true);
}

async function search(page: Page, lang: Lang, samples: Record<Lang, Buffer>) {
  await start(page, lang);
  await openSample(page, lang, samples);
  await page.getByRole('button', { name: /^(Search|بحث)$/ }).click();
  await expect(searchBox(page)).toBeFocused();
}

for (const lang of LANGS) {
  test(`a phone keeps its layout while the keyboard is up (${lang})`, async ({ page, samples }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await search(page, lang, samples);
    await atBottom(page);

    // The keyboard: the window is wider than high now, which is not a phone on its side.
    await page.setViewportSize({ width: 360, height: 320 });
    await expect(toolBar(page)).toBeHidden();
    await expect(searchBox(page)).toBeFocused();
    const area = (await page.getByTestId('reading-area').boundingBox())!;
    expect(area.width).toBe(360);
    expect(Math.round(area.y + area.height)).toBe(320);

    await page.setViewportSize({ width: 360, height: 640 });
    await atBottom(page);

    // Turned while the keyboard is up: on its side the tools stand beside the page, and upright again they do not.
    await page.setViewportSize({ width: 360, height: 320 });
    await expect(toolBar(page)).toBeHidden(); // the keyboard has been seen before the device turns
    await page.setViewportSize({ width: 640, height: 180 });
    await atSide(page);
    await expect(searchBox(page)).toBeFocused();
    await page.setViewportSize({ width: 360, height: 320 });
    await expect(toolBar(page)).toBeHidden();
    await page.setViewportSize({ width: 360, height: 640 });
    await atBottom(page);
  });

  test(`a tablet lying down keeps its pages at the side while the keyboard is up (${lang})`, async ({
    page,
    samples,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await search(page, lang, samples);
    await expect(pictures(page)).toBeVisible();
    await atBottom(page);

    await page.setViewportSize({ width: 1280, height: 380 });
    await expect(toolBar(page)).toBeHidden();
    await expect(pictures(page)).toBeVisible();
    await expect(searchBox(page)).toBeFocused();

    // Turned with the keyboard up, and back.
    await page.setViewportSize({ width: 800, height: 860 });
    await expect(pictures(page)).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 380 });
    await expect(pictures(page)).toBeVisible();
    await expect(toolBar(page)).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 800 });
    await atBottom(page);
  });

  test(`a window that gets low with nothing typed takes the layout of its size (${lang})`, async ({
    page,
    samples,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    await page.setViewportSize({ width: 360, height: 320 });
    await atSide(page);
  });
}
