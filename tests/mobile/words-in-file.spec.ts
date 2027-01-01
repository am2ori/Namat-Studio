/** On a phone too, the words of typed text and of a stamp can be found in the saved file. */
import { documentWith } from '../shared/textMarks';
import { textOf } from '../shared/pageLook';
import { button, drawn, expect, LANGS, openFiles, phoneOf, start, test } from './helpers';

for (const lang of LANGS) {
  test(`a stamp keeps its words in the saved file (${lang})`, async ({ page }) => {
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'stamped.pdf', bytes: await documentWith([]) }]);
    await drawn(page);
    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'ختم', 'Stamp', lang).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: lang === 'ar' ? /مُـعـتـمَـد/ : /APPROVED/ })
      .first()
      .click();
    await button(page, 'تم', 'Done', lang).click();
    await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
    await expect.poll(() => phoneOf(page).saved.length).toBe(1);
    const words = await textOf(page, phoneOf(page).saved[0].bytes);
    expect(words).toContain('APPROVED');
    expect(words).toContain(lang === 'ar' ? 'مُـعـتـمَـد ✓' : 'APPROVED ✓');
  });
}
