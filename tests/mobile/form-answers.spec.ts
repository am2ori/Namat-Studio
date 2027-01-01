/** On a phone too, a filled form keeps its answers in its fields. */
import {
  boxesOf,
  changedElsewhere,
  expectLooks,
  fill,
  filled,
  fullForm,
  looksOf,
  signedFile,
  valuesOf,
} from '../shared/forms';
import { drawn, expect, LANGS, openFiles, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const save = async (page: Page) => {
  const before = phoneOf(page).saved.length;
  await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(before + 1);
  return phoneOf(page).saved[before].bytes;
};

for (const lang of LANGS) {
  test(`every kind of field holds its answer in the saved file, and another's change wins (${lang})`, async ({
    page,
  }) => {
    const empty = await fullForm();
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'form.pdf', bytes: empty }]);
    await drawn(page);
    await fill(page, lang);
    const saved = await save(page);
    expect(await valuesOf(saved)).toEqual(filled(lang));
    expectLooks(await looksOf(page, saved, await boxesOf(empty)));

    await openFiles(page, lang, [{ name: 'theirs.pdf', bytes: await changedElsewhere(saved) }]);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('theirs');
    await drawn(page);
    await expect(page.locator('[title$=": name"] input')).toHaveValue('Omar Changed');
    await expect(page.locator('[title$=": person.city"] input')).toHaveValue(filled(lang).city);
    await page.locator('[title$=": person.city"] input').fill('Irbid');
    expect(await valuesOf(await save(page))).toEqual({
      ...filled(lang),
      name: 'Omar Changed',
      agree: false,
      city: 'Irbid',
    });
  });
}

for (const lang of LANGS) {
  test(`a signed file is not written over without asking (${lang})`, async ({ page }) => {
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'signed.pdf', bytes: await signedFile() }]);
    await drawn(page);
    const words = lang === 'ar' ? ['توقيع وتعبئة', 'علامة صح', 'تم'] : ['Fill & sign', 'Check mark', 'Done'];
    for (const word of words) await page.getByRole('button', { name: word, exact: true }).click();
    await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
    const dialog = page.getByTestId('confirm-dialog');
    await dialog.getByRole('button', { name: lang === 'ar' ? 'حفظ كنسخة' : 'Save as a copy' }).click();
    await expect.poll(() => phoneOf(page).saved.map((s) => s.how)).toEqual(['saveAs']);
    // The copy is now the file of the document, and is this app's own: nothing more is asked.
    await page.getByRole('button', { name: words[0], exact: true }).click();
    await page.getByRole('button', { name: words[1], exact: true }).click();
    await page.getByRole('button', { name: words[2], exact: true }).click();
    await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
    await expect.poll(() => phoneOf(page).saved.map((s) => s.how)).toEqual(['saveAs', 'overwrite']);
  });
}
