import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

/** The app in the windows people have: a laptop, half of a screen, and the smallest size the desktop app allows. */
const WIDTHS = [1920, 1536, 1366, 1280, 1093, 960, 800];

/** Names of the buttons in `area` that are cut off, or lie under something else. */
const outOfReach = (page: Page, area: string) =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLElement>(`${selector} button`)]
        .filter((button) => {
          const box = button.getBoundingClientRect();
          if (box.width === 0) return false;
          const middle = box.top + box.height / 2;
          return [box.left + 3, box.left + box.width / 2, box.right - 3].some(
            (x) => !button.contains(document.elementFromPoint(x, middle))
          );
        })
        .map((button) => button.innerText || button.title || button.ariaLabel),
    area
  );

const pageList = (page: Page) => page.getByTestId('thumbnails-list');

for (const lang of ['ar', 'en'] as const) {
  test(`every button of the bars is in sight and in reach at every width (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openPdf(page, await makeSamplePdf(3));
    if (lang === 'en') await page.getByRole('button', { name: 'English' }).click();
    const modes = lang === 'ar' ? ['قراءة وتعبئة', 'تعديل وتوقيع'] : ['Read & Fill', 'Edit & Sign'];
    for (const mode of modes) {
      await page.locator(`button[aria-pressed][title="${mode}"]`).click();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 600 });
        for (const area of ['[data-testid="app-menu-bar"]', '[data-testid="workspace-toolbar"]', 'footer']) {
          await expect.poll(() => outOfReach(page, area), `${mode}, ${width} wide, ${area}`).toEqual([]);
        }
      }
    }
  });

  test(`every button of the slideshow is in reach on a small screen (${lang})`, async ({ page }) => {
    await page.addInitScript(() => {
      Element.prototype.requestFullscreen = async () => {}; // the window keeps the size of the test
    });
    await page.setViewportSize({ width: 1024, height: 768 });
    await openPdf(page, await makeSamplePdf(3));
    if (lang === 'en') await page.getByRole('button', { name: 'English' }).click();
    await page.keyboard.press('F5');
    for (const width of [1280, 1024, 800]) {
      await page.setViewportSize({ width, height: 600 });
      await page.mouse.move(300, 200);
      await page.mouse.move(320, 220); // the controls hide after a while
      await expect
        .poll(() => outOfReach(page, '[data-testid="slideshow-controls"]'), `${width} wide`)
        .toEqual([]);
    }
  });
}

test('a window that gets narrow does not end up behind the page list, which comes back with the room', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(3));
  await expect(pageList(page)).toBeVisible();
  await page.setViewportSize({ width: 960, height: 900 }); // half of a screen
  await expect(pageList(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(pageList(page)).toBeVisible();

  await page.getByRole('button', { name: 'إغلاق الشريط الجانبي' }).click();
  for (let i = 0; i < 5; i += 1) {
    await page.setViewportSize({ width: 960, height: 900 });
    await page.setViewportSize({ width: 1400, height: 900 });
  }
  await page.waitForTimeout(200);
  await expect(pageList(page)).toHaveCount(0); // the user closed it
});

test('with many files open the tab of the shown one is in sight, and the wheel reaches the others', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await openPdf(page, await makeSamplePdf(3), 'first of many files.pdf');
  const pdf = await makeSamplePdf(2);
  const input = page.locator('input[type=file][accept="application/pdf"]').first();
  const tabs = page.locator('[data-testid^="doc-tab-"]');
  for (let i = 2; i <= 9; i += 1) {
    await input.setInputFiles({ name: `file number ${i}.pdf`, mimeType: 'application/pdf', buffer: pdf });
    await expect(tabs).toHaveCount(i);
  }
  await expect(tabs.last()).toBeInViewport({ ratio: 0.95 });
  await expect(tabs.first()).not.toBeInViewport();
  await tabs.last().hover();
  for (let i = 0; i < 10; i += 1) await page.mouse.wheel(0, -300);
  await expect(tabs.first()).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Control+Shift+Tab');
  await expect(page.locator('[data-testid^="doc-tab-"][data-active]')).toBeInViewport({ ratio: 0.95 });
});
