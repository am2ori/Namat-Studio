/** Fingers and pens with real touch events, going back step by step, and turning the device in the middle of work. */
import type { Page } from '@playwright/test';
import { button, expect, inArea, LANGS, marks, openSample, start, test, touch, type Lang } from './helpers';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const scrolled = (page: Page) => page.getByTestId('reading-area').evaluate((e) => e.scrollTop);
const pageWidth = async (page: Page) =>
  (await page.locator('[data-page-number]').first().boundingBox())!.width;

async function ready(page: Page, samples: Record<Lang, Buffer>) {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  return touch(page);
}

test('reading: one tap hides the bars, a finger scrolls, two taps and two fingers zoom', async ({
  page,
  samples,
}) => {
  const finger = await ready(page, samples);
  const chip = page.getByTestId('page-chip');
  const at = await inArea(page, 0.9, 0.5);

  await finger.drag(await inArea(page, 0.5, 0.8), await inArea(page, 0.5, 0.2));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  await expect(chip).toBeVisible();

  await page.touchscreen.tap(at.x, at.y);
  await expect(chip).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Editing tools' })).toHaveCount(0);
  await page.touchscreen.tap(at.x, at.y + 4);
  await expect(chip).toBeVisible();

  // The first tap of two must not hide the bars.
  const fitted = await pageWidth(page);
  await page.waitForTimeout(400); // longer than the time in which a second tap counts
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(() => pageWidth(page)).toBeGreaterThan(fitted * 1.7);
  await expect(chip).toBeVisible();
  await page.waitForTimeout(400);
  await page.touchscreen.tap(at.x, at.y);
  await page.touchscreen.tap(at.x, at.y);
  await expect.poll(() => pageWidth(page)).toBeLessThan(fitted * 1.1);

  const middle = await inArea(page, 0.5, 0.5);
  const two = (spread: number) => [
    { x: middle.x - spread, y: middle.y, id: 1 },
    { x: middle.x + spread, y: middle.y, id: 2 },
  ];
  await finger.send('touchStart', two(40));
  for (const spread of [55, 70, 85, 100]) await finger.send('touchMove', two(spread));
  await finger.send('touchEnd', []);
  await expect.poll(() => pageWidth(page)).toBeGreaterThan(fitted * 1.6);
});

test('two fingers go on zooming when the text under them is drawn anew', async ({ page, samples }) => {
  const finger = await ready(page, samples);
  const fitted = await pageWidth(page);
  const lines = page.locator('[data-page-number="1"] .namat-text-layer span');
  const middleOf = async (i: number) => {
    const box = (await lines.nth(i).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [upper, lower] = [await middleOf(0), await middleOf(3)];
  /** Each finger on a line of text, then `factor` times as far from the other as at the start. */
  const two = (factor: number) => [
    { ...upper, id: 1 },
    { x: upper.x + (lower.x - upper.x) * factor, y: upper.y + (lower.y - upper.y) * factor, id: 2 },
  ];

  await finger.send('touchStart', two(1));
  await finger.send('touchMove', two(1.3));
  await expect.poll(() => pageWidth(page)).toBeGreaterThan(fitted * 1.2);
  await page.locator('[data-page-number="1"] .namat-text-layer').evaluate((layer) => layer.replaceChildren());
  await finger.send('touchMove', two(2));
  await expect.poll(() => pageWidth(page)).toBeGreaterThan(fitted * 1.8);
  await finger.send('touchEnd', []);
});

for (const lang of LANGS) {
  test(`page by page, a sideways flick turns the page, mirrored (${lang})`, async ({ page, samples }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    const finger = await touch(page);
    await button(page, 'المزيد', 'More', lang).click();
    await button(page, 'صفحة بصفحة', 'Page by page', lang).click();
    await page.keyboard.press('Escape');
    const chip = page.getByTestId('page-chip');
    const forward = lang === 'ar' ? [0.2, 0.8] : [0.8, 0.2];
    await finger.drag(await inArea(page, forward[0], 0.5), await inArea(page, forward[1], 0.52));
    await expect(chip).toContainText('2 / 4');
    await finger.drag(await inArea(page, forward[1], 0.5), await inArea(page, forward[0], 0.52));
    await expect(chip).toContainText('1 / 4');
  });
}

test('without a pen, one finger draws and two fingers scroll', async ({ page, samples }) => {
  const finger = await ready(page, samples);
  await press(page, 'Comment');
  await press(page, 'Pen');
  await finger.drag(await inArea(page, 0.3, 0.3), await inArea(page, 0.6, 0.45));
  await expect(marks(page)).toHaveCount(1);
  expect(await scrolled(page)).toBe(0);

  const a = await inArea(page, 0.3, 0.7);
  const b = await inArea(page, 0.7, 0.7);
  const two = (dy: number) => [
    { ...a, y: a.y - dy, id: 1 },
    { ...b, y: b.y - dy, id: 2 },
  ];
  await finger.send('touchStart', [two(0)[0]]);
  await finger.send('touchStart', two(0));
  for (let dy = 30; dy <= 210; dy += 30) await finger.send('touchMove', two(dy));
  await finger.send('touchEnd', []);
  await expect.poll(() => scrolled(page)).toBeGreaterThan(120);
  await expect(marks(page)).toHaveCount(1);
});

test('once a pen draws, a finger only scrolls, and a palm beside the pen changes nothing', async ({
  page,
  samples,
}) => {
  const finger = await ready(page, samples);
  await press(page, 'Comment');
  await press(page, 'Pen');
  await finger.pen(await inArea(page, 0.3, 0.3), await inArea(page, 0.6, 0.4));
  await expect(marks(page)).toHaveCount(1);

  await finger.drag(await inArea(page, 0.5, 0.8), await inArea(page, 0.5, 0.3));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(150);
  await expect(marks(page)).toHaveCount(1);

  // The palm lands and slides while the pen is on the page.
  const before = await scrolled(page);
  const width = await pageWidth(page);
  const from = await inArea(page, 0.3, 0.3);
  const cdp = await page.context().newCDPSession(page);
  const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
    });
  await pen('mousePressed', from.x, from.y);
  await pen('mouseMoved', from.x + 40, from.y + 10);
  const palm = await inArea(page, 0.7, 0.85);
  await finger.send('touchStart', [{ ...palm, id: 7 }]);
  await finger.send('touchMove', [{ x: palm.x, y: palm.y - 80, id: 7 }]);
  await finger.send('touchEnd', []);
  await pen('mouseMoved', from.x + 80, from.y + 20);
  await pen('mouseReleased', from.x + 80, from.y + 20);
  await expect(marks(page)).toHaveCount(2);
  expect(await scrolled(page)).toBe(before);
  expect(await pageWidth(page)).toBe(width);
});

/** A page goes on moving a little after the finger has left it, longer on a busy machine. */
async function atRest(page: Page) {
  let last = -1;
  await expect
    .poll(
      async () => {
        const before = last;
        last = await scrolled(page);
        return last === before;
      },
      { intervals: [150] }
    )
    .toBe(true);
}

test('a finger that scrolls places no text, moves no mark, and while reading picks none', async ({
  page,
  samples,
}) => {
  const finger = await ready(page, samples);
  await press(page, 'Comment');
  await press(page, 'Text');
  await finger.drag(await inArea(page, 0.5, 0.8), await inArea(page, 0.5, 0.4));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(100);
  await expect(marks(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await press(page, 'Box');
  await atRest(page);
  // How far it moved differs, so the box is drawn on a page and not at a place of the screen, where a gap may be.
  const sheet = (await page.locator('[data-page-number="2"]').boundingBox())!;
  const at = (x: number, y: number) => ({ x: sheet.x + sheet.width * x, y: sheet.y + sheet.height * y });
  await finger.drag(at(0.2, 0.1), at(0.7, 0.3));
  await expect(marks(page)).toHaveCount(1);
  await press(page, 'Done');
  const style = () => marks(page).first().getAttribute('style');
  const place = await style();
  const top = await scrolled(page);
  await finger.drag(await inArea(page, 0.5, 0.5), await inArea(page, 0.5, 0.2));
  await expect.poll(() => scrolled(page)).toBeGreaterThan(top);
  expect(await style()).toBe(place);
});

test('a quick stroke is whole though the app was too busy to draw it meanwhile', async ({
  page,
  samples,
}) => {
  await ready(page, samples);
  await press(page, 'Comment');
  /** Everything from the first touch to lifting the finger arrives before anything is drawn again. */
  const stroke = () =>
    page.locator('[data-page-number="1"]').evaluate((sheet) => {
      const { left, top, width, height } = sheet.getBoundingClientRect();
      const at = (part: number) => ({ clientX: left + width * part, clientY: top + height * part });
      const target = document.elementFromPoint(at(0.2).clientX, at(0.2).clientY)!;
      target.setPointerCapture = () => {}; // these events have no real finger
      const send = (type: string, part: number) =>
        target.dispatchEvent(
          new PointerEvent(type, { ...at(part), pointerId: 7, pointerType: 'touch', bubbles: true })
        );
      send('pointerdown', 0.2);
      for (const part of [0.25, 0.3, 0.35, 0.4]) send('pointermove', part);
      send('pointerup', 0.4);
    });
  const widthOnPage = async () => (await marks(page).last().boundingBox())!.width / (await pageWidth(page));

  await press(page, 'Box');
  await stroke();
  await expect(marks(page)).toHaveCount(1);
  expect(await widthOnPage()).toBeCloseTo(0.2, 1);
  await press(page, 'Pen');
  await stroke();
  await expect(marks(page)).toHaveCount(2);
  expect(await widthOnPage()).toBeCloseTo(0.22, 1);
});

test('selected words and a resting finger offer what can be done', async ({ page, samples }) => {
  const finger = await ready(page, samples);
  const at = await inArea(page, 0.9, 0.9);
  await finger.send('touchStart', [at]);
  await expect(page.getByRole('dialog', { name: 'Options for this place' })).toBeVisible();
  await finger.send('touchEnd', []);
  await expect(page.getByRole('dialog')).toBeVisible(); // lifting the finger does not close it
  await press(page, 'Add Sticky Note');
  await expect(marks(page)).toHaveCount(1);
  await press(page, 'Done').catch(() => {});

  await page.evaluate(() => {
    const word = [...document.querySelectorAll('.namat-text-layer span')].find((s) =>
      s.textContent!.includes('Garden')
    )!;
    getSelection()!.selectAllChildren(word);
  });
  const bar = page.getByRole('toolbar', { name: 'Options of the selected text' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Highlight Selection' }).tap();
  await expect.poll(() => marks(page).count()).toBeGreaterThan(1);
});

test('going back closes one thing at a time and loses nothing', async ({ page, samples }) => {
  await ready(page, samples);
  // What Android's back does is this same list (back.ts); here a keyboard asks for it.
  const back = () => page.keyboard.press('Escape');
  const chip = page.getByTestId('page-chip');

  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Stamp');
  await expect(page.getByRole('dialog')).toBeVisible();
  await back();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: 'Options of the chosen item' })).toBeVisible();
  await back(); // the chosen mark
  await expect(page.getByRole('toolbar', { name: 'Options of the chosen item' })).toHaveCount(0);
  await back(); // editing
  await expect(chip).toBeVisible();

  await press(page, 'Tools');
  await press(page, 'Watermark');
  await back();
  await expect(page.getByRole('dialog', { name: 'Document tools' })).toBeVisible();
  await back();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await press(page, 'Search');
  await page.keyboard.press('Escape'); // a keyboard goes back the same way
  await expect(page.getByRole('searchbox')).toHaveCount(0);

  await press(page, 'Pages');
  await press(page, 'Select pages');
  await back();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pages');
  await back();
  await expect(chip).toBeVisible();

  await back(); // to the files; the document stays open
  await expect(button(page, '', 'Open a file', 'en')).toBeVisible();
  await expect(page.locator('main li')).toContainText('Unsaved changes');
  await page.locator('main li > button').first().click();
  await expect(marks(page)).toHaveCount(1);
});

test('turning the device while drawing and while typing loses nothing', async ({ page, samples }) => {
  const finger = await ready(page, samples);
  await press(page, 'Comment');
  await press(page, 'Pen');
  const from = await inArea(page, 0.3, 0.3);
  await finger.send('touchStart', [from]);
  await finger.send('touchMove', [{ x: from.x + 40, y: from.y + 20 }]);
  await page.setViewportSize({ width: 844, height: 390 });
  await finger.send('touchMove', [{ x: from.x + 80, y: from.y + 30 }]);
  await finger.send('touchEnd', []);
  await expect(marks(page)).toHaveCount(1);
  await expect(button(page, '', 'Pen', 'en')).toHaveAttribute('aria-pressed', 'true');

  await press(page, 'Text');
  const at = await inArea(page, 0.5, 0.5);
  await page.touchscreen.tap(at.x, at.y);
  const box = page.getByRole('dialog').getByRole('textbox');
  await box.pressSequentially('half a sen');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(box).toHaveValue('half a sen');
  await expect(box).toBeFocused();
  await box.pressSequentially('tence');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(box).toHaveValue('half a sentence');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await expect(marks(page)).toHaveCount(2);
  await expect(marks(page).last()).toContainText('half a sentence');
});

test('after a pen, a finger can be asked to draw again', async ({ page, samples }) => {
  const finger = await ready(page, samples);
  await press(page, 'Comment');
  await press(page, 'Pen');
  const again = page.getByRole('switch', { name: 'Draw with the finger' });
  await expect(again).toHaveCount(0);
  await finger.pen(await inArea(page, 0.3, 0.3), await inArea(page, 0.6, 0.4));
  await expect(marks(page)).toHaveCount(1);
  await again.click();
  await finger.drag(await inArea(page, 0.3, 0.5), await inArea(page, 0.6, 0.6));
  await expect(marks(page)).toHaveCount(2);
  expect(await scrolled(page)).toBe(0);
});
