/** Everything typed is on the page and in the file, broken into the same lines in both. */
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { extractEditablePdfState } from '../../src/services/editablePdf';
import { installFakeSavePicker, readSaves } from './helpers';
import {
  allWords,
  documentWith,
  forgetWritten,
  formDocument,
  linesShown,
  marksOf,
  scaleOfPage,
  spyOnWriting,
  textsOf,
  words,
  written,
  zoomTo,
} from '../shared/textMarks';

const save = async (page: Page, count: number) => {
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(count);
  return (await readSaves(page))[count - 1];
};

const chooseLanguage = (page: Page, lang: 'ar' | 'en') =>
  page.addInitScript((chosen) => localStorage.setItem('namat_lang', chosen), lang);

/** These documents have one page. */
async function openPdf(page: Page, pdf: Buffer, name: string) {
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name,
    mimeType: 'application/pdf',
    buffer: pdf,
  });
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
}

test.beforeEach(async ({ page }) => {
  await installFakeSavePicker(page);
  await spyOnWriting(page);
});

for (const lang of ['ar', 'en'] as const) {
  test(`the lines on the screen are the lines of the file, at any zoom (${lang})`, async ({ page }) => {
    const marks = marksOf(lang);
    await openPdf(page, await documentWith(marks), 'marks.pdf');
    await expect(page.locator('[data-mark-line]').first()).toBeVisible();
    let first: string[][] | undefined;
    for (const [i, zoom] of [0.5, 1, 2].entries()) {
      await zoomTo(page, zoom);
      const shown = await linesShown(page);
      // The same lines at every zoom, with every word of what was typed.
      first ??= shown;
      expect(shown).toEqual(first);
      shown.forEach((lines, n) => expect(allWords(lines.join(' '))).toEqual(allWords(marks[n].text!)));
      // Each line has the room it needs: none runs out of its box, none below it.
      const outside = await page.locator('[data-annotation-id]').evaluateAll((boxes) =>
        boxes.flatMap((box) => {
          const frame = box.getBoundingClientRect();
          return [...box.querySelectorAll('[data-mark-line]')].filter((line) => {
            const range = document.createRange();
            range.selectNodeContents(line);
            const text = range.getBoundingClientRect();
            return (
              text.width > 0 &&
              (text.left < frame.left - 1.5 ||
                text.right > frame.right + 1.5 ||
                text.bottom > frame.bottom + 1.5)
            );
          });
        })
      );
      expect(outside).toHaveLength(0);
      await forgetWritten(page);
      await save(page, i + 1);
      const drawn = (await written(page)).map((w) => w.text);
      for (const line of shown.flat()) expect(drawn).toContain(line);
      expect(drawn.filter((t) => t !== 'Note')).toEqual(shown.flat());
    }
    // A box near the lower edge moved up to hold its text, and is still on the page.
    const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
    for (const id of ['t-long', 'n-long']) {
      const box = (await page.locator(`[data-annotation-id="${id}"]`).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(sheet.y + sheet.height + 1);
    }
    // What was kept in the file is what was typed, and where it was put: showing it changed nothing.
    const kept = (await extractEditablePdfState(new Uint8Array((await readSaves(page))[2])))!;
    expect(kept.envelope.annotations).toEqual(marks);
  });

  test(`what is typed on the page stays whole in the file (${lang})`, async ({ page }) => {
    await chooseLanguage(page, lang);
    await openPdf(page, await documentWith([]), 'typed.pdf');
    await zoomTo(page, 1);
    await page
      .getByRole('button', { name: lang === 'ar' ? 'تعديل وتوقيع' : 'Edit & Sign' })
      .first()
      .click();
    await page
      .getByRole('button', { name: lang === 'ar' ? 'نص مباشر' : 'Add Text' })
      .first()
      .click();
    const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
    await page.mouse.click(sheet.x + 200, sheet.y + 120);
    const field = page.locator('[data-annotation-id] textarea');
    const text = `${words(lang, 90)}\n${words(lang, 90)}`;
    const before = (await field.boundingBox())!.height;
    await field.fill(text);
    // While typing, the box grows with the text and nothing scrolls out of sight.
    expect((await field.boundingBox())!.height).toBeGreaterThan(before * 2);
    expect(await field.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(2);
    await page.mouse.click(sheet.x + 40, sheet.y + sheet.height / 2);
    await expect(field).toHaveCount(0);
    const shown = (await linesShown(page)).flat();
    expect(allWords(shown.join(' '))).toEqual(allWords(text));
    await forgetWritten(page);
    const saved = await save(page, 1);
    expect((await written(page)).map((w) => w.text)).toEqual(shown);
    expect((await PDFDocument.load(saved)).getPageCount()).toBe(1);
  });
}

test('a turned page shows and writes the same lines', async ({ page }) => {
  const marks = marksOf('ar').slice(0, 2);
  await openPdf(page, await documentWith(marks, { rotate: 90 }), 'turned.pdf');
  await expect(page.locator('[data-mark-line]').first()).toBeVisible();
  const shown = (await linesShown(page)).flat();
  await forgetWritten(page);
  await save(page, 1);
  expect((await written(page)).map((w) => w.text)).toEqual(shown);
});

test('a text longer than the page is said, not cut in silence', async ({ page }) => {
  const [long] = marksOf('en').slice(2, 3);
  const tooLong = { ...long, width: 0.3, text: textsOf('en')[2] };
  await chooseLanguage(page, 'en');
  await openPdf(page, await documentWith([tooLong]), 'long.pdf');
  await expect(page.getByTestId('toast')).toContainText('longer than the page');
  await save(page, 1);
  await expect(page.getByTestId('toast')).toContainText('Not all of the text shows in the file');
});

for (const lang of ['ar', 'en'] as const) {
  test(`the letters of a form field get smaller until its text fits, on screen and in the file (${lang})`, async ({
    page,
  }) => {
    await chooseLanguage(page, lang);
    await openPdf(page, await formDocument(), 'form.pdf');
    await zoomTo(page, 1);
    const inputs = page.locator('[data-page-number="1"] input[type=text], [data-page-number="1"] textarea');
    await expect(inputs).toHaveCount(2);
    const one = words(lang, 45);
    const several = words(lang, 180);
    await inputs.nth(0).fill(one);
    await inputs.nth(1).fill(several);
    let sizes: number[] | undefined;
    for (const [i, zoom] of [0.5, 1, 2].entries()) {
      await zoomTo(page, zoom);
      const scale = await scaleOfPage(page);
      const shown = await inputs.evaluateAll((els) =>
        els.map((el) => parseFloat(getComputedStyle(el).fontSize))
      );
      // The same size in page points at every zoom.
      sizes ??= shown.map((size) => size / scale);
      shown.forEach((size, n) => expect(size / scale).toBeCloseTo(sizes![n], 0));
      expect(await inputs.nth(0).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(2);
      await forgetWritten(page);
      await save(page, i + 1);
      const drawn = await written(page);
      expect(drawn[0].text).toBe(one);
      expect(drawn[0].size * scale).toBeCloseTo(shown[0], 0);
      const rest = drawn.slice(1);
      expect(allWords(rest.map((w) => w.text).join(' '))).toEqual(allWords(several));
      expect(rest[0].size * scale).toBeCloseTo(shown[1], 0);
      // The last line ends inside the field.
      expect(3 + (rest.length - 1) * rest[0].size * 1.32 + rest[0].size).toBeLessThanOrEqual(70);
    }
    expect(sizes![0]).toBeLessThan(13.2);
    await inputs.nth(0).fill(words(lang, 400));
    await expect(page.getByTestId('toast')).toContainText(
      lang === 'ar' ? 'أطول من حقله' : 'too long for its field'
    );
  });
}

test('larger letters, a copy and undo keep every word', async ({ page }) => {
  const [mark] = marksOf('en').slice(1, 2);
  await chooseLanguage(page, 'en');
  await openPdf(page, await documentWith([mark]), 'again.pdf');
  await zoomTo(page, 1);
  await page.getByRole('button', { name: 'Edit & Sign' }).last().click(); // the tab, after the menu of that name
  const marks = page.locator('[data-annotation-id]');
  const whole = async (count: number) => {
    await expect(marks).toHaveCount(count);
    // The chosen mark is a textarea; a click on the empty page lets it go.
    const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
    await page.mouse.click(sheet.x + 10, sheet.y + 10);
    await expect(marks.locator('textarea')).toHaveCount(0);
    const shown = await linesShown(page);
    for (const lines of shown) expect(allWords(lines.join(' '))).toEqual(allWords(mark.text!));
    return shown;
  };
  const before = await whole(1);
  await marks.first().click();
  await page.getByTitle('Increase Font Size').click();
  await page.getByTitle('Increase Font Size').click();
  const larger = await whole(1);
  expect(larger[0].length).toBeGreaterThan(before[0].length);
  await marks.first().click();
  await page.getByTitle('Duplicate Item').click();
  await whole(2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await whole(1)).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await whole(1)).not.toEqual(before);
});
