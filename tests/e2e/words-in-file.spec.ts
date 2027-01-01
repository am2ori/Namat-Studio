/** The words of typed text, notes, stamps and filled fields lie under their picture, to be searched and copied. */
import { expect, test, type Page } from '@playwright/test';
import { extractEditablePdfState } from '../../src/services/editablePdf';
import { installFakeSavePicker, readSaves } from './helpers';
import { documentWith, formDocument, marksOf } from '../shared/textMarks';
import { textOf } from '../shared/pageLook';

const SENTENCE = 'فاتورة رقم 125 من مُحَمَّد بتاريخ الأحد';
const marks = () => {
  const [short] = marksOf('ar');
  return [
    { ...short, id: 'a', text: SENTENCE, x: 0.1, y: 0.1, width: 0.8 },
    { ...short, id: 'b', text: 'total (net) 40', x: 0.1, y: 0.2, width: 0.8 },
    {
      ...short,
      id: 'n',
      type: 'note' as const,
      noteTitle: 'تنبيه',
      text: 'راجع المرفق',
      x: 0.1,
      y: 0.3,
      width: 0.5,
      height: 0.15,
    },
  ];
};

async function open(page: Page, bytes: Buffer) {
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'words.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

const save = async (page: Page, count: number) => {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return (await readSaves(page))[count - 1];
};

const finalCopy = async (page: Page, count: number) => {
  await page.locator('div.z-30.shadow-sm.shrink-0.border-b').first().getByTitle('خيارات الحفظ').click();
  await page
    .getByRole('button', { name: /تصدير نسخة مسطّحة/ })
    .last()
    .click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return (await readSaves(page))[count - 1];
};

const LINES = [SENTENCE, 'total (net) 40', 'تنبيه', 'راجع المرفق'];

test('the saved file and the final copy say their words, each once, and a second save adds none', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  await open(page, await documentWith(marks()));
  await page.locator('[data-mark-line]').first().waitFor();
  const saved = await save(page, 1);
  expect((await textOf(page, saved)).sort()).toEqual([...LINES].sort());
  const final = await finalCopy(page, 2);
  expect((await textOf(page, final)).sort()).toEqual([...LINES].sort());

  // Opened here again, the words go with the pictures: nothing is there twice, now or after the next save.
  const state = (await extractEditablePdfState(new Uint8Array(saved)))!;
  expect(await textOf(page, Buffer.from(state.basePdfBytes))).toEqual([]);
  await open(page, saved);
  await page.locator('[data-mark-line]').first().waitFor();
  await page.getByRole('button', { name: 'تدوير' }).first().click();
  const again = await save(page, 1);
  expect((await textOf(page, again)).length).toBe(LINES.length);
});

test('a final copy opened here finds an Arabic sentence, marks the place and gives it as it was typed', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  await open(page, await documentWith(marks()));
  await page.locator('[data-mark-line]').first().waitFor();
  const painted = (await page.locator('[data-mark-line]', { hasText: 'فاتورة' }).boundingBox())!;
  const sheetBefore = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  const final = await finalCopy(page, 1);
  await open(page, final);
  const layer = page.locator('[data-page-number="1"] [data-testid="pdf-text-layer"]');
  await expect(layer.locator('span').first()).toBeAttached();
  await page.keyboard.press('Control+f');
  await page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...').fill('من مُحَمَّد');
  await expect(page.getByTestId('search-counter')).toHaveText('1 من 1');
  const found = (await layer.locator('mark').first().boundingBox())!;
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  // On the painted line, as a share of the page.
  expect((found.y + found.height / 2 - sheet.y) / sheet.height).toBeCloseTo(
    (painted.y + painted.height / 2 - sheetBefore.y) / sheetBefore.height,
    1
  );
  expect(found.x).toBeGreaterThanOrEqual(sheet.x + sheet.width * 0.1);
  expect(found.x + found.width).toBeLessThanOrEqual(sheet.x + sheet.width * 0.9);
  const copied = await layer.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    return getSelection()!.toString();
  });
  expect(copied.normalize()).toContain(SENTENCE.normalize());
});

test('a final copy of a filled form says what was typed into its fields, and the editable file does not twice', async ({
  page,
}) => {
  await installFakeSavePicker(page);
  await open(page, await formDocument());
  await page.locator('[data-page-number="1"] input[type=text]').fill('سارة أحمد رقم 12');
  const saved = await save(page, 1);
  // In the editable file the words are in the field itself.
  expect(await textOf(page, saved)).toEqual([]);
  const final = await finalCopy(page, 2);
  expect(await textOf(page, final)).toEqual(['سارة أحمد رقم 12']);
});
