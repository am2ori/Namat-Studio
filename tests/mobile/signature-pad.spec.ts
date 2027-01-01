/** The pad for a signature: dots are drawn, one pointer draws, and a fast line has no corners. */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, start, test, touch } from './helpers';

const pad = (page: Page) => page.getByRole('img', { name: /^(Draw your signature here|ارسم توقيعك هنا)$/ });
const place = (page: Page) =>
  page.getByRole('button', { name: /^(Place signature on the page|وضع التوقيع على الصفحة)$/ });

/** Is there ink near this point of the picture? */
const inked = (page: Page, x: number, y: number) =>
  pad(page).evaluate(
    (el, [px, py]) => {
      const data = (el as HTMLCanvasElement).getContext('2d')!.getImageData(px - 1, py - 1, 3, 3).data;
      return data.some((v, i) => i % 4 === 3 && v > 0);
    },
    [x, y]
  );

/** Where a point of the picture is on the screen. */
async function on(page: Page, x: number, y: number) {
  const box = (await pad(page).boundingBox())!;
  return { x: box.x + (x / 600) * box.width, y: box.y + (y / 220) * box.height };
}

for (const lang of LANGS) {
  test(`a tap is a dot, an empty pad gives nothing to place (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    await page.getByRole('button', { name: /^(Fill & sign|توقيع وتعبئة)$/ }).click();
    await page.getByRole('button', { name: /^(Signature|توقيع)$/ }).click();
    await expect(place(page)).toBeDisabled();
    const finger = await touch(page);
    const dot = await on(page, 300, 110);
    await finger.send('touchStart', [dot]);
    await finger.send('touchEnd', []);
    await expect.poll(() => inked(page, 300, 110)).toBe(true);
    await expect(place(page)).toBeEnabled();
  });

  test(`a second finger draws nothing, and a fast line is a curve (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    await drawn(page);
    await page.getByRole('button', { name: /^(Fill & sign|توقيع وتعبئة)$/ }).click();
    await page.getByRole('button', { name: /^(Signature|توقيع)$/ }).click();
    const finger = await touch(page);
    const [a, b, c] = [await on(page, 100, 150), await on(page, 300, 50), await on(page, 500, 150)];
    const [palm, moved] = [await on(page, 80, 200), await on(page, 400, 200)];
    await finger.send('touchStart', [{ ...a, id: 1 }]);
    await finger.send('touchStart', [
      { ...a, id: 1 },
      { ...palm, id: 2 },
    ]);
    await finger.send('touchMove', [
      { ...b, id: 1 },
      { ...moved, id: 2 },
    ]);
    await finger.send('touchMove', [
      { ...c, id: 1 },
      { ...moved, id: 2 },
    ]);
    await finger.send('touchEnd', []);
    // The palm's path is empty.
    await expect.poll(() => inked(page, 500, 150)).toBe(true);
    for (const x of [80, 240, 400]) expect(await inked(page, x, 200), `${x}`).toBe(false);
    // Three points: the line passes below the middle one and does not break there.
    expect(await inked(page, 300, 75)).toBe(true);
    expect(await inked(page, 300, 52)).toBe(false);
  });
}

test('a pen wins over a finger: what the finger drew meanwhile goes', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await drawn(page);
  await page.getByRole('button', { name: 'Fill & sign' }).click();
  await page.getByRole('button', { name: 'Signature' }).click();
  const hand = await touch(page);
  const [palm, on1] = [await on(page, 80, 190), await on(page, 140, 190)];
  await hand.send('touchStart', [palm]);
  await hand.send('touchMove', [on1]);
  await expect.poll(() => inked(page, 80, 190)).toBe(true);
  await hand.pen(await on(page, 200, 60), await on(page, 400, 60));
  await hand.send('touchEnd', []);
  await expect.poll(() => inked(page, 300, 60)).toBe(true);
  expect(await inked(page, 80, 190)).toBe(false);
});
