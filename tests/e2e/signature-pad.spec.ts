import { expect, test, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// The pad for a signature on the computer: a click is a dot, one pointer draws, and a fast line has no corners.

test.use({ hasTouch: true });

const pad = (page: Page) => page.locator('canvas[width="600"][height="220"]');
const inked = (page: Page, x: number, y: number) =>
  pad(page).evaluate(
    (el, [px, py]) => {
      const data = (el as HTMLCanvasElement).getContext('2d')!.getImageData(px - 2, py - 2, 5, 5).data;
      return data.some((v, i) => i % 4 === 3 && v > 0);
    },
    [x, y]
  );
const on = async (page: Page, x: number, y: number) => {
  const box = (await pad(page).boundingBox())!;
  return { x: box.x + (x / 600) * box.width, y: box.y + (y / 220) * box.height };
};
const place = (page: Page) => page.getByRole('button', { name: /اعتماد وإدراج التوقيع/ }).first();

async function openPad(page: Page) {
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
  await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await bar.getByRole('button', { name: /توقيع/ }).last().click();
  await expect(pad(page)).toBeVisible();
}

test('a click is a dot, and an empty pad gives nothing to place', async ({ page }) => {
  await openPad(page);
  await expect(place(page)).toBeDisabled();
  const dot = await on(page, 300, 110);
  await page.mouse.click(dot.x, dot.y);
  await expect.poll(() => inked(page, 300, 110)).toBe(true);
  await expect(place(page)).toBeEnabled();
});

test('a second finger draws nothing, and a fast line is a curve', async ({ page }) => {
  await openPad(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as never });
  const [a, b, c] = [await on(page, 100, 150), await on(page, 300, 50), await on(page, 500, 150)];
  const [palm, moved] = [await on(page, 80, 200), await on(page, 400, 200)];
  await send('touchStart', [{ ...a, id: 1 }]);
  await send('touchStart', [
    { ...a, id: 1 },
    { ...palm, id: 2 },
  ]);
  await send('touchMove', [
    { ...b, id: 1 },
    { ...moved, id: 2 },
  ]);
  await send('touchMove', [
    { ...c, id: 1 },
    { ...moved, id: 2 },
  ]);
  await send('touchEnd', []);
  await expect.poll(() => inked(page, 500, 150)).toBe(true);
  for (const x of [80, 240, 400]) expect(await inked(page, x, 200), `${x}`).toBe(false);
  expect(await inked(page, 300, 75)).toBe(true);
  expect(await inked(page, 300, 52)).toBe(false);
});

test('a pad that was closed in the middle of a line draws again when it is opened', async ({ page }) => {
  await openPad(page);
  const [a, b] = [await on(page, 100, 110), await on(page, 200, 110)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.keyboard.press('Escape');
  await expect(pad(page)).toHaveCount(0);
  await page.mouse.up();
  const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
  await bar.getByRole('button', { name: /توقيع/ }).last().click();
  await expect(pad(page)).toBeVisible();
  await expect(place(page)).toBeDisabled();
  const dot = await on(page, 300, 110);
  await page.mouse.click(dot.x, dot.y);
  await expect.poll(() => inked(page, 300, 110)).toBe(true);
  await expect(place(page)).toBeEnabled();
});

test('a long typed name is whole, and a look at it leaves what was drawn', async ({ page }) => {
  await openPad(page);
  const dot = await on(page, 300, 110);
  await page.mouse.click(dot.x, dot.y);
  await page.getByRole('button', { name: 'كتابة الاسم' }).click();
  await page.getByRole('textbox', { name: /اكتب اسمك/ }).fill('Alexandra Montgomery-Whitfield');
  const seen = page.getByRole('img', { name: 'Alexandra Montgomery-Whitfield' });
  const ink = await seen.evaluate(async (el) => {
    const picture = el as HTMLImageElement;
    await picture.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [600, 220];
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(picture, 0, 0);
    return [0, 40, 552, 592].map((x) =>
      ctx.getImageData(x, 0, 8, 220).data.some((v, i) => i % 4 === 3 && v > 0)
    );
  });
  expect(ink).toEqual([false, true, true, false]);

  await page.getByRole('button', { name: 'رسم باليد' }).click();
  expect(await inked(page, 300, 110)).toBe(true);
  await expect(place(page)).toBeEnabled();
});
