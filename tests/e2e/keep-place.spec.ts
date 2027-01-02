import { expect, test, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// What is being read stays where it is when the pages get another size: page 80 of a long document became page 74 with
// one step of zoom, because the scroll position is only a number of pixels.

const area = (page: Page) => page.getByLabel('منطقة عرض المستند');

/** The page at a point of the window, and how far down and across it the point is. */
const under = (page: Page, x: number, y: number) =>
  area(page).evaluate(
    (view, [px, py]) => {
      for (const sheet of view.querySelectorAll<HTMLElement>('[data-page-number]')) {
        const b = sheet.getBoundingClientRect();
        if (b.top <= py && b.bottom >= py)
          return {
            page: Number(sheet.dataset.pageNumber),
            down: (py - b.top) / b.height,
            across: (px - b.left) / b.width,
          };
      }
      return { page: 0, down: 0, across: 0 };
    },
    [x, y]
  );

async function readInTheMiddle(page: Page) {
  await openPdf(page, await makeSamplePdf(120), 'long.pdf', 120);
  await page.keyboard.press('End');
  await expect.poll(() => area(page).evaluate((view) => view.scrollTop)).toBeGreaterThan(1000);
  await area(page).evaluate((view) => {
    const sheet = view.querySelector('[data-page-number="80"]')!;
    view.scrollTop += sheet.getBoundingClientRect().top - view.getBoundingClientRect().top + 150;
  });
  await page.waitForTimeout(400);
  const box = (await area(page).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + 1 };
}

test('zooming, "fit width", a panel and a smaller window keep the line at the upper edge', async ({
  page,
}) => {
  const { x, y } = await readInTheMiddle(page);
  const before = await under(page, x, y);
  expect(before.page).toBe(80);
  const same = async () => {
    await page.waitForTimeout(500);
    const now = await under(page, x, y);
    expect(now.page).toBe(80);
    expect(Math.abs(now.down - before.down)).toBeLessThan(0.01);
  };
  for (const keys of [
    'Control+=',
    'Control+=',
    'Control+=',
    'Control+-',
    'Control+0',
    'Control+2',
    'F4',
    'F4',
  ]) {
    await page.keyboard.press(keys);
    await same();
  }
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(600);
  expect((await under(page, 500, y)).page).toBe(80);
});

test('the wheel with Control zooms about the mouse', async ({ page }) => {
  await readInTheMiddle(page);
  const at = { x: 600, y: 600 };
  await page.mouse.move(at.x, at.y);
  const before = await under(page, at.x, at.y);
  const width = async () => (await page.locator('main [data-page-number="80"]').boundingBox())!.width;
  const first = await width();
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(width).toBeGreaterThan(first * 1.3);
  await page.waitForTimeout(500);
  const after = await under(page, at.x, at.y);
  expect(after.page).toBe(before.page);
  expect(Math.abs(after.down - before.down)).toBeLessThan(0.01);
});

test('at the start of a document the upper edge of the first page stays in sight', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(5), 'short.pdf', 5);
  for (const keys of ['Control+=', 'Control+=', 'Control+2']) {
    await page.keyboard.press(keys);
    await page.waitForTimeout(400);
    expect(await area(page).evaluate((view) => view.scrollTop)).toBeLessThan(2);
  }
});

test('a second document begins at its first page, though the first one was read far down', async ({
  page,
}) => {
  await readInTheMiddle(page);
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'second.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(119),
  });
  await expect(page.getByText('1 / 119').first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(await area(page).evaluate((view) => view.scrollTop)).toBeLessThan(2);
});

test('"fit width" after zooming out with the wheel stays at the start of the document', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(5), 'short.pdf', 5);
  const width = async () => (await page.locator('main [data-page-number="1"]').boundingBox())!.width;
  const top = () => area(page).evaluate((view) => view.scrollTop);
  await expect.poll(width).toBeGreaterThan(0);
  const fitted = await width();
  const box = (await area(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
  await page.keyboard.down('Control');
  for (let i = 0; i < 2; i++) await page.mouse.wheel(0, 100);
  await page.keyboard.up('Control');
  await expect.poll(width).toBeLessThan(fitted - 20);
  await expect.poll(top).toBe(0);
  await page.getByTitle('ملاءمة عرض الشاشة').first().click();
  await expect.poll(width).toBe(fitted);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await top()).toBe(0);
});

test('back in a document after another, the same lines are at the upper edge', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(5), 'first.pdf', 5);
  await page
    .locator('input[type=file][accept="application/pdf"][multiple]')
    .first()
    .setInputFiles({ name: 'second.pdf', mimeType: 'application/pdf', buffer: await makeSamplePdf(5) });
  await expect(page.locator('[data-testid^="doc-tab-"]')).toHaveCount(2);
  const tab = (name: string) => page.locator('[data-testid^="doc-tab-"]').getByRole('button', { name });
  const top = () => area(page).evaluate((view) => Math.round(view.scrollTop));
  await tab('first.pdf').click();
  await expect(tab('first.pdf')).toHaveAttribute('aria-current', 'page');
  await area(page).evaluate((view) => view.scrollTo(0, 1450));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const read = await top();
  expect(read).toBeGreaterThan(1000);
  await tab('second.pdf').click();
  await expect.poll(top).toBe(0);
  await tab('first.pdf').click();
  await expect.poll(async () => Math.abs((await top()) - read)).toBeLessThanOrEqual(2);
});
