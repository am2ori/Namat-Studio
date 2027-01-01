/** On a phone too, everything typed is on the page and in the file, broken into the same lines. */
import {
  allWords,
  documentWith,
  forgetWritten,
  linesShown,
  marksOf,
  spyOnWriting,
  words,
  written,
  zoomTo,
} from '../shared/textMarks';
import { button, drawn, expect, LANGS, openFiles, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const save = async (page: Page) => {
  const before = phoneOf(page).saved.length;
  await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(before + 1);
};

for (const lang of LANGS) {
  test(`the lines on the screen are the lines of the file, at any zoom (${lang})`, async ({ page }) => {
    const marks = marksOf(lang);
    await spyOnWriting(page);
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'marks.pdf', bytes: await documentWith(marks) }]);
    await drawn(page);
    await expect(page.locator('[data-mark-line]').first()).toBeAttached();
    let first: string[][] | undefined;
    for (const zoom of [0.5, 1, 2]) {
      await zoomTo(page, zoom);
      const shown = await linesShown(page);
      first ??= shown;
      expect(shown).toEqual(first);
      shown.forEach((lines, n) => expect(allWords(lines.join(' '))).toEqual(allWords(marks[n].text!)));
    }
    // A change elsewhere, so that there is something to save.
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'علامة صح', 'Check mark', lang).click();
    await button(page, 'تم', 'Done', lang).click();
    await forgetWritten(page);
    await save(page);
    const inFile = (await written(page)).map((w) => w.text).filter((t) => t !== 'Note' && t !== '✓');
    expect(inFile).toEqual(first!.flat());
  });

  test(`what is typed with the phone's keyboard stays whole (${lang})`, async ({ page }) => {
    await spyOnWriting(page);
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'typed.pdf', bytes: await documentWith([]) }]);
    await drawn(page);
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'نص', 'Text', lang).click();
    const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
    await page.touchscreen.tap(sheet.x + sheet.width / 2, sheet.y + sheet.height / 3);
    const text = `${words(lang, 90)}\n${words(lang, 90)}`;
    await page.getByRole('dialog').getByRole('textbox').fill(text);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: lang === 'ar' ? 'تم' : 'Done' })
      .click();
    await button(page, 'تم', 'Done', lang).click();
    const shown = (await linesShown(page)).flat();
    expect(allWords(shown.join(' '))).toEqual(allWords(text));
    await forgetWritten(page);
    await save(page);
    expect((await written(page)).map((w) => w.text)).toEqual(shown);
  });
}
