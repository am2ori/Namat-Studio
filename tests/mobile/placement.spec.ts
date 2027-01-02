/** A new mark lands where the person is looking, and a picture has its own shape. */
import { button, expect, marks, openSample, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const area = (page: Page) => page.getByTestId('reading-area');

/** Whether the newest mark lies whole between the bars, and how far it is from the middle of its page's part there. */
async function seen(page: Page) {
  const view = (await area(page).boundingBox())!;
  const mark = (await marks(page).last().boundingBox())!;
  // The part of the mark's page that is between the bars.
  const sheet = (await area(page)
    .locator('[data-page-number]')
    .filter({
      has: page.locator(
        `[data-annotation-id="${await marks(page).last().getAttribute('data-annotation-id')}"]`
      ),
    })
    .first()
    .boundingBox())!;
  const top = Math.max(view.y, sheet.y);
  const bottom = Math.min(view.y + view.height, sheet.y + sheet.height);
  return {
    inside:
      mark.x >= view.x - 1 &&
      mark.y >= view.y - 1 &&
      mark.x + mark.width <= view.x + view.width + 1 &&
      mark.y + mark.height <= view.y + view.height + 1,
    fromMiddle: Math.abs(mark.y + mark.height / 2 - (top + bottom) / 2) / view.height,
    mark,
  };
}

for (const [name, size] of [
  ['a phone', { width: 390, height: 844 }],
  ['a tablet on its side', { width: 1280, height: 800 }],
] as const) {
  test(`marks land in the middle of what is on the screen of ${name}`, async ({ page, samples }) => {
    await page.setViewportSize(size);
    await start(page, 'en');
    const phone = phoneOf(page);
    await openSample(page, 'en', samples);
    await press(page, 'Fill & sign');
    // Halfway down the first page.
    await area(page).evaluate((view) => {
      const sheet = view.querySelector('[data-page-number="1"]')!.getBoundingClientRect();
      view.scrollTop += sheet.top - view.getBoundingClientRect().top + sheet.height * 0.45;
    });
    await press(page, 'Check mark');
    await expect(marks(page)).toHaveCount(1);
    expect(await seen(page)).toMatchObject({ inside: true });

    // A picture three times as wide as it is high.
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 300;
      canvas.height = 100;
      canvas.getContext('2d')!.fillRect(0, 0, 300, 100);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    phone.picture = { name: 'wide.png', bytes: Buffer.from(png, 'base64') };
    await press(page, 'Image');
    await expect(marks(page)).toHaveCount(2);
    const picture = await seen(page);
    expect(picture.inside).toBe(true);
    expect(picture.fromMiddle).toBeLessThan(0.1);
    expect(picture.mark.width / picture.mark.height).toBeCloseTo(3, 1);

    // Its corner keeps the shape.
    const corner = (await area(page).getByTitle('Drag to resize box').boundingBox())!;
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await page.mouse.down();
    await page.mouse.move(corner.x + corner.width / 2 - 40, corner.y + corner.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await seen(page)).mark.width).toBeLessThan(picture.mark.width - 20);
    const smaller = (await seen(page)).mark;
    expect(smaller.width / smaller.height).toBeCloseTo(3, 1);
  });
}
