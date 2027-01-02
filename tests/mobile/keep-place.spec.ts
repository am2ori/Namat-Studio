/** What is being read stays where it is while the pages change their size: a side panel, a turned device, a zoom. */
import { PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { button, drawn, expect, inArea, openFiles, start, test, touch } from './helpers';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();

async function long(name: string, [width, height] = [595, 842]) {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 200; n++)
    doc.addPage([width, height]).drawText(`Page ${n}`, { x: 200, y: 300, size: 60 });
  return { name, bytes: Buffer.from(await doc.save()) };
}

async function openLong(page: Page) {
  await start(page, 'en');
  await openFiles(page, 'en', [await long('long.pdf')]);
  await expect(page.getByTestId('page-chip')).toContainText('1 / 200');
}

/** What lies at a point of the reading area: the page, and how far down and across it. */
const under = (page: Page, x: number, y: number) =>
  page.getByTestId('reading-area').evaluate(
    (area, [left, top]) => {
      const box = area.getBoundingClientRect();
      const [px, py] = [box.left + box.width * left, box.top + box.height * top];
      for (const sheet of area.querySelectorAll<HTMLElement>('[data-page-number]')) {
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
/** The page at the upper edge; low pages, such as slides, leave a gap further down. */
const topPage = async (page: Page) => (await under(page, 0.5, 0.1)).page;

async function goTo(page: Page, number: number) {
  await page.getByTestId('page-chip').click();
  const sheet = page.getByRole('dialog', { name: 'Go to page' });
  await sheet.getByRole('textbox').fill(String(number));
  await sheet.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

for (const [device, width, height] of [
  ['tablet', 834, 1194],
  ['tablet on its side', 1194, 834],
  ['phone on its side', 844, 390],
  ['phone', 390, 844],
] as const) {
  test(`${device}: "Go to page" shows that page, also after the panel has closed and the device was turned`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openLong(page);
    await goTo(page, 150);
    const chip = page.getByTestId('page-chip');
    await expect.poll(() => topPage(page)).toBe(150);
    await page.waitForTimeout(500); // whatever still comes must not move it
    expect(await topPage(page)).toBe(150);
    await expect(chip).toContainText('150 / 200');

    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(700);
    expect(await topPage(page)).toBe(150);
    await expect(chip).toContainText('150 / 200');
  });
}

test('a tablet that is turned while somebody reads in the middle of a page keeps the line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await openLong(page);
  await goTo(page, 90);
  await page.getByTestId('reading-area').evaluate((area) => area.scrollBy(0, 400));
  await page.waitForTimeout(300);
  const before = await under(page, 0.5, 0);
  expect(before.page).toBe(90);
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.waitForTimeout(700);
  const after = await under(page, 0.5, 0);
  expect(after.page).toBe(90);
  expect(after.down).toBeCloseTo(before.down, 2);
});

test('two fingers and two taps zoom about the place that they touch, far down in a document', async ({
  page,
}) => {
  await openLong(page);
  const finger = await touch(page);
  await goTo(page, 120);
  await page.waitForTimeout(400);
  const area = (await page.getByTestId('reading-area').boundingBox())!;
  const width = async () => (await page.locator('[data-page-number="120"]').boundingBox())!.width;
  const fitted = await width();
  const at = [0.6, 0.3] as const;
  const point = { x: area.x + area.width * at[0], y: area.y + area.height * at[1] };
  const before = await under(page, ...at);
  const same = async () => {
    await page.waitForTimeout(500);
    const now = await under(page, ...at);
    expect(now.page).toBe(120);
    expect(Math.abs(now.down - before.down)).toBeLessThan(0.01);
    expect(Math.abs(now.across - before.across)).toBeLessThan(0.02);
  };

  const two = (spread: number) => [
    { x: point.x - spread, y: point.y, id: 1 },
    { x: point.x + spread, y: point.y, id: 2 },
  ];
  await finger.send('touchStart', two(40));
  for (const spread of [50, 60, 70, 80]) {
    await finger.send('touchMove', two(spread));
    await page.waitForTimeout(40);
  }
  await finger.send('touchEnd', []);
  await expect.poll(width).toBeGreaterThan(fitted * 1.7);
  await same();

  // Two taps: back to the width of the screen, and closer again.
  await page.touchscreen.tap(point.x, point.y);
  await page.touchscreen.tap(point.x, point.y);
  await expect.poll(width).toBeLessThan(fitted * 1.1);
  await page.waitForTimeout(500);
  const fit = await under(page, ...at);
  expect(fit.page).toBe(120);
  expect(Math.abs(fit.down - before.down)).toBeLessThan(0.01);
  await page.touchscreen.tap(point.x, point.y);
  await page.touchscreen.tap(point.x, point.y);
  await expect.poll(width).toBeGreaterThan(fitted * 1.7);
  await same();
});

test('"Rotate this page" turns the page that is seen', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await openLong(page);
  await goTo(page, 150);
  await expect.poll(() => topPage(page)).toBe(150);
  await press(page, 'More');
  await page.getByRole('button', { name: /^Rotate this page/ }).click();
  const shape = async () => {
    const box = (await page.locator('[data-page-number="150"]').boundingBox())!;
    return box.width / box.height;
  };
  await expect.poll(shape).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await topPage(page)).toBe(150);
});

test('every open document keeps its own place, and a new one begins at its first page', async ({ page }) => {
  await openLong(page);
  const chip = page.getByTestId('page-chip');
  const at = async (number: number) => {
    await expect.poll(() => topPage(page)).toBe(number);
    await page.waitForTimeout(500);
    expect(await topPage(page)).toBe(number);
    await expect(chip).toContainText(`${number} / 200`);
  };
  await goTo(page, 150);
  await at(150);
  await openFiles(page, 'en', [await long('slides.pdf', [842, 595])]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('slides');
  await at(1);
  await goTo(page, 60);
  await at(60);
  const show = async (name: string) => {
    await page.getByRole('heading', { level: 1 }).getByRole('button').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
  };
  await show('long');
  await at(150);
  await show('slides');
  await at(60);
});

test('another way of showing the pages and back stays at the page that was read', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await start(page, 'en');
  await openFiles(page, 'en', [await long('slides.pdf', [960, 540])]);
  await goTo(page, 50);
  await expect.poll(() => topPage(page)).toBe(50);
  // Read on, without a jump, and not in the same moment.
  await page.waitForTimeout(300);
  await page.getByTestId('reading-area').evaluate((e) => (e.scrollTop += e.clientHeight * 0.8));
  await page.waitForTimeout(500);
  const read = Number((await page.getByTestId('page-chip').textContent())!.match(/(\d+) \/ 200/)![1]);
  expect(read).toBeGreaterThan(51);
  const look = async (name: string) => {
    await press(page, 'More');
    await press(page, name);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await look('Page by page');
  await expect(page.locator('[data-testid="reading-area"] [data-page-number]')).toHaveCount(1);
  await look('Continuous');
  await expect.poll(() => topPage(page)).toBe(read);
  await expect(page.getByTestId('page-chip')).toContainText(`${read} / 200`);
});

test('the browser pushing the view back sideways does not move the current page on', async ({ page }) => {
  // What happens while a panel narrows or widens the reading area, made to happen by itself: sideways room that is gone
  // in the moment the pages change their height, so the browser scrolls back to the new end.
  await page.setViewportSize({ width: 834, height: 1194 });
  await start(page, 'en');
  await openFiles(page, 'en', [await long('slides.pdf', [960, 540])]);
  const area = page.getByTestId('reading-area');
  await goTo(page, 10);
  await expect.poll(() => topPage(page)).toBe(10);
  await area.evaluate((el) => {
    const room = document.createElement('div');
    room.id = 'room';
    room.style.width = `${el.clientWidth + 200}px`;
    el.firstElementChild!.append(room);
    el.scrollLeft = el.scrollWidth;
  });
  await page.waitForTimeout(300);
  await goTo(page, 50);
  await expect.poll(() => topPage(page)).toBe(50);
  await page.waitForTimeout(300);
  await expect(page.getByTestId('page-chip')).toContainText('50 / 200');
  await area.evaluate((el) => {
    // The column of pages is the first thing in what is scrolled; a little higher, and the sideways room gone.
    (el.firstElementChild!.firstElementChild as HTMLElement).style.paddingBottom = '60px';
    document.getElementById('room')!.remove();
  });
  await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBe(0);
  await page.waitForTimeout(500); // whatever still comes must not move it
  await expect(page.getByTestId('page-chip')).toContainText('50 / 200');
  expect(await topPage(page)).toBe(50);
});

test('the page number and "Rotate this page" follow the fingers', async ({ page }) => {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 4; n++) doc.addPage([595, 842]).drawText(`Page ${n}`, { x: 60, y: 760, size: 30 });
  await page.setViewportSize({ width: 360, height: 740 });
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'four.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  await page.waitForTimeout(600);
  const fingers = await touch(page);
  const pinch = async (down: number, from: number, to: number) => {
    const at = await inArea(page, 0.5, down);
    const two = (apart: number) => [
      { x: at.x - apart, y: at.y, id: 1 },
      { x: at.x + apart, y: at.y, id: 2 },
    ];
    await fingers.send('touchStart', two(from));
    for (let i = 1; i <= 6; i++) await fingers.send('touchMove', two(from + ((to - from) * i) / 6));
    await fingers.send('touchEnd', []);
    await page.waitForTimeout(500);
  };
  await pinch(0.5, 150, 30);
  await pinch(0.75, 30, 150);
  await pinch(0.75, 30, 150);
  // Only page 2 is on the screen now. Nobody has scrolled.
  const seen = await page.getByTestId('reading-area').evaluate((area) => {
    const view = area.getBoundingClientRect();
    return [...area.querySelectorAll<HTMLElement>('[data-page-number]')]
      .filter((sheet) => {
        const box = sheet.getBoundingClientRect();
        return box.bottom > view.top && box.top < view.bottom;
      })
      .map((sheet) => sheet.dataset.pageNumber);
  });
  expect(seen).toEqual(['2']);
  await expect(page.getByTestId('page-chip')).toContainText('2 / 4');
  await press(page, 'More');
  await page.getByRole('button', { name: /^Rotate this page/ }).click();
  const shape = async (number: number) => {
    const box = (await page.locator(`[data-page-number="${number}"]`).boundingBox())!;
    return box.width / box.height;
  };
  await expect.poll(() => shape(2)).toBeGreaterThan(1);
  expect(await shape(1)).toBeLessThan(1);
});

async function pages(name: string, count: number) {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= count; n++) doc.addPage([595, 842]).drawText(`Page ${n}`, { x: 60, y: 760, size: 30 });
  return { name, bytes: Buffer.from(await doc.save()) };
}

// The browser tells of a scroll only with its next picture; the new file may be open before.
test('the place is still there after another file was opened', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 });
  await start(page, 'en');
  await openFiles(page, 'en', [await pages('long.pdf', 420)]);
  await drawn(page);
  const title = page.getByRole('heading', { level: 1 });
  const top = () =>
    page.getByTestId('reading-area').evaluate((area) => {
      const line = area.getBoundingClientRect().top + area.clientHeight * 0.1;
      const sheet = [...area.querySelectorAll<HTMLElement>('[data-page-number]')].find(
        (s) => s.getBoundingClientRect().bottom > line
      );
      return Number(sheet?.dataset.pageNumber);
    });
  for (let i = 1; i <= 3; i++) {
    await page.getByTestId('page-chip').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('textbox').fill('200');
    await page.getByRole('dialog').getByRole('textbox').press('Enter');
    await expect.poll(top).toBe(200);
    await page.getByTestId('reading-area').evaluate((area) => area.scrollBy(0, 333));
    await page.waitForTimeout(600);
    await openFiles(page, 'en', [await pages(`short-${i}.pdf`, 4)]);
    await expect(title).toContainText(`short-${i}`);
    await page.waitForTimeout(1500);
    await title.getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', { name: /^long/ }).first().click();
    await page.waitForTimeout(2000);
    expect(await top(), `return ${i}`).toBe(200);
  }
});
