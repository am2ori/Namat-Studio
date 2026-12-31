import { expect, test, type Page } from '@playwright/test';
import { arabicPdf, PAGE, placeOf, STORES, type Store } from '../arabicPdf';
import { openPdf } from './helpers';

const LINES = [
  'عقد إيجار وحدة سكنية',
  'قيمة الإيجار السنوي 38,500 ريال',
  'يتحمل المستأجر أعمال الصيانة الأساسية',
];

const twoPages = (store: Store) => arabicPdf([LINES, ['صفحة أخرى عن الإيجار']], store);

const layer = (page: Page) => page.locator('[data-page-number="1"] [data-testid="pdf-text-layer"]');
const marks = (page: Page) => layer(page).locator('mark');
const plain = (text: string) => text.replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ھ/g, 'ه');

async function search(page: Page, query: string) {
  await page.keyboard.press('Control+f');
  await page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...').fill(query);
}

/** A place in points of the PDF, as a place on the screen. */
async function onScreen(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await layer(page).boundingBox())!;
  return [box.x + (x / PAGE.width) * box.width, box.y + (y / PAGE.height) * box.height];
}

for (const store of STORES) {
  test.describe(`an Arabic PDF that holds ${store}`, () => {
    test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

    test('every word is found, and the mark lies on the word', async ({ page }) => {
      await openPdf(page, twoPages(store), 'arabic.pdf', 2);
      const counter = page.getByTestId('search-counter');

      for (const [line, word] of [
        [1, 'الإيجار'],
        [2, 'المستأجر'],
        [2, 'الأساسية'],
        [1, '38,500'],
        [1, 'السنوي 38,500 ريال'],
      ] as const) {
        await search(page, word);
        await expect(counter).toHaveText(word === 'الإيجار' ? '1 من 2' : '1 من 1');
        await expect(marks(page)).toHaveCount(1);
        await expect(marks(page)).toHaveClass(/namat-search-mark-active/);

        const place = placeOf(LINES[line], line, word);
        const [left, base] = await onScreen(page, place.left, place.baseLine);
        const [right] = await onScreen(page, place.right, place.baseLine);
        const [, top] = await onScreen(page, 0, place.baseLine - place.size * 0.5);
        const mark = (await marks(page).boundingBox())!;
        const letter = (right - left) / word.length;
        expect(Math.abs(mark.x - left), `${word}: left end`).toBeLessThan(letter);
        expect(Math.abs(mark.x + mark.width - right), `${word}: right end`).toBeLessThan(letter);
        expect(mark.y).toBeLessThan(top);
        expect(mark.y + mark.height).toBeGreaterThan(base);
        expect(mark.height).toBeLessThan((base - top) * 4);
      }

      await search(page, 'كلمة غير موجودة');
      await expect(counter).toHaveText('0');
      await expect(marks(page)).toHaveCount(0);
    });

    test('text that is selected with the mouse is copied as it reads', async ({ page }) => {
      await openPdf(page, twoPages(store), 'arabic.pdf', 2);
      await expect(layer(page).locator('span').first()).toBeAttached();
      const first = placeOf(LINES[1], 1, LINES[1]);
      const last = placeOf(LINES[2], 2, LINES[2]);
      const from = await onScreen(page, first.right - 1, first.baseLine - 5);
      const to = await onScreen(page, last.left + 1, last.baseLine - 5);

      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move((from[0] + to[0]) / 2, from[1], { steps: 4 });
      await page.mouse.move(...to, { steps: 6 });
      await page.mouse.up();
      await page.keyboard.press('Control+c');
      const copied = () => page.evaluate(() => navigator.clipboard.readText());
      await expect.poll(async () => plain(await copied())).toBe(`${LINES[1]}\n${LINES[2]}`);

      // the same from the menu of the right mouse button
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await page.mouse.click(from[0] - 20, from[1], { button: 'right' });
      await page.getByRole('menuitem', { name: /نسخ النص المحدد/ }).click();
      await expect.poll(async () => plain(await copied())).toBe(`${LINES[1]}\n${LINES[2]}`);
    });
  });
}

test.describe('selecting with one quick movement of the mouse', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  /** Presses at one place, is at the other one at the next movement already, and copies. */
  async function dragAndCopy(page: Page, from: [number, number], to: [number, number]) {
    await page.evaluate(() => navigator.clipboard.writeText('nothing'));
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to);
    await page.mouse.up();
    await page.keyboard.press('Control+c');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('nothing');
    return plain(await page.evaluate(() => navigator.clipboard.readText()));
  }
  const ends = async (page: Page, line: number) => {
    const place = placeOf(LINES[line], line, LINES[line]);
    return {
      right: await onScreen(page, place.right - 1, place.baseLine - 5),
      left: await onScreen(page, place.left + 1, place.baseLine - 5),
      beyond: await onScreen(page, place.left - 30, place.baseLine - 5),
    };
  };

  for (const store of STORES) {
    test(`takes the first and the last letters too: ${store}`, async ({ page }) => {
      await openPdf(page, twoPages(store), 'arabic.pdf', 2);
      await expect(layer(page).locator('span').first()).toBeAttached();
      const [second, third] = [await ends(page, 1), await ends(page, 2)];

      expect(await dragAndCopy(page, second.right, second.left)).toBe(LINES[1]);
      await page.mouse.click(...third.beyond); // lets go of it
      expect(await page.evaluate(() => getSelection()!.isCollapsed)).toBe(true);
      expect(await dragAndCopy(page, second.right, third.beyond)).toBe(`${LINES[1]}\n${LINES[2]}`);
      await page.mouse.click(...second.beyond);
      expect(await dragAndCopy(page, third.left, second.right)).toBe(`${LINES[1]}\n${LINES[2]}`);

      // a part of a line, up to a word in its middle
      const word = placeOf(LINES[1], 1, 'السنوي');
      await page.mouse.click(...third.beyond);
      expect(
        await dragAndCopy(page, second.right, await onScreen(page, word.left + 1, word.baseLine - 5))
      ).toBe('قيمة الإيجار السنوي');
    });
  }

  test('goes on to the next page', async ({ page }) => {
    await openPdf(page, twoPages('letters-from-left'), 'arabic.pdf', 2);
    const other = page.locator('[data-page-number="2"] [data-testid="pdf-text-layer"]');
    await expect(other.locator('span').first()).toBeAttached();
    const { right } = await ends(page, 2);
    const box = (await other.boundingBox())!;
    const word = placeOf('صفحة أخرى عن الإيجار', 0, 'أخرى');
    const to: [number, number] = [
      box.x + ((word.left + 1) / PAGE.width) * box.width,
      box.y + ((word.baseLine - 5) / PAGE.height) * box.height,
    ];
    expect(await dragAndCopy(page, right, to)).toBe(`${LINES[2]}\nصفحة أخرى`);
  });

  test('on a page that is turned', async ({ page }) => {
    await openPdf(page, twoPages('letters-from-right'), 'arabic.pdf', 2);
    await page.getByRole('button', { name: 'تدوير' }).first().click();
    await expect
      .poll(async () => {
        const box = await page.locator('[data-page-number="1"] canvas').first().boundingBox();
        return box ? box.height > box.width : false;
      })
      .toBe(true);
    const word = placeOf(LINES[0], 0, 'إيجار وحدة');
    const turned = async (x: number): Promise<[number, number]> => {
      const box = (await layer(page).boundingBox())!;
      return [
        box.x + (1 - (word.baseLine - 5) / PAGE.height) * box.width,
        box.y + (x / PAGE.width) * box.height,
      ];
    };
    // the text is turned a moment after the picture of the page
    await expect(layer(page)).toHaveAttribute('data-main-rotation', '90');
    await expect
      .poll(async () =>
        page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.tagName,
          await turned((word.left + word.right) / 2)
        )
      )
      .toBe('SPAN');
    expect(await dragAndCopy(page, await turned(word.right - 1), await turned(word.left + 1))).toBe(
      'إيجار وحدة'
    );
  });

  test('the selection goes on when the page moves under a mouse that rests', async ({ page }) => {
    await openPdf(page, twoPages('letters-from-left'), 'arabic.pdf', 2);
    await expect(layer(page).locator('span').first()).toBeAttached();
    const [first, second] = [await ends(page, 0), await ends(page, 1)];
    await page.mouse.move(...first.right);
    await page.mouse.down();
    await page.mouse.move(...first.left);
    // the page moves up by one line
    await page.mouse.wheel(0, second.left[1] - first.left[1]);
    const selected = () => page.evaluate(() => getSelection()!.toString().replace(/\s/g, '').length);
    const letters = (count: number) => LINES.slice(0, count).join('').replace(/\s/g, '').length;
    await expect.poll(selected).toBeGreaterThan(letters(1) + 5);
    await page.mouse.up();
    expect(await selected()).toBeGreaterThan(letters(1) + 5);
    expect(await selected()).toBeLessThanOrEqual(letters(2));
  });

  test('a double click still selects a word, and Shift goes on from there', async ({ page }) => {
    await openPdf(page, twoPages('lines'), 'arabic.pdf', 2);
    await expect(layer(page).locator('span').first()).toBeAttached();
    const selected = async () => (await page.evaluate(() => getSelection()!.toString())).trim();
    const word = placeOf(LINES[0], 0, 'وحدة');
    await page.mouse.dblclick(...(await onScreen(page, (word.left + word.right) / 2, word.baseLine - 5)));
    expect(await selected()).toBe('وحدة');
    const { left } = await ends(page, 0);
    await page.keyboard.down('Shift');
    await page.mouse.click(...left);
    await page.keyboard.up('Shift');
    expect(await selected()).toBe('وحدة سكنية');
  });
});

test('a phrase that goes on in the next line gets a mark on each line', async ({ page }) => {
  await openPdf(page, twoPages('lines'), 'arabic.pdf', 2);
  await search(page, 'سكنية قيمة');
  await expect(page.getByTestId('search-counter')).toHaveText('1 من 1');
  await expect(marks(page)).toHaveCount(2);
});

test('on a page that is turned, marks and selection stay on the words', async ({ page }) => {
  await openPdf(page, twoPages('lines'), 'arabic.pdf', 2);
  await search(page, 'المستأجر');
  await expect(marks(page)).toHaveCount(1);
  const place = placeOf(LINES[2], 2, 'المستأجر');
  const sheet = page.locator('[data-page-number="1"] canvas').first();

  /** Where the word is when the page was turned `turns` times, in parts of the page: [left, top, right, bottom]. */
  const expected = (turns: number) => {
    let points = [place.left, place.right].map((x) => [x / PAGE.width, place.baseLine / PAGE.height]);
    for (let i = 0; i < turns; i++) points = points.map(([x, y]) => [1 - y, x]);
    return points;
  };
  for (let turns = 0; turns < 4; turns++) {
    const ends = expected(turns);
    await expect
      .poll(async () => {
        const [box, mark] = [await sheet.boundingBox(), await marks(page).boundingBox()];
        if (!box || !mark || box.width > box.height !== (turns % 2 === 0)) return 'not turned yet';
        const [x, y] = [0, 1].map((axis) => (ends[0][axis] + ends[1][axis]) / 2);
        const inside = (at: number, from: number, size: number) => at > from && at < from + size;
        return (
          inside(box.x + x * box.width, mark.x, mark.width) &&
          inside(box.y + y * box.height, mark.y, mark.height)
        );
      }, `turned ${turns} times`)
      .toBe(true);
    await expect(marks(page)).toHaveCount(1);

    // the word lies under the pointer as well
    const [start, end] = await sheet
      .boundingBox()
      .then((box) => ends.map(([x, y]) => [box!.x + x * box!.width, box!.y + y * box!.height]));
    const word = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('.namat-text-layer span')?.textContent ?? '',
      [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]
    );
    expect(word).toContain('المستأجر');
    if (turns < 3) await page.getByRole('button', { name: 'تدوير' }).first().click();
  }
});
