/** "Merge a file" and "Extract pages" carry what belongs to the pages. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import * as parts from '../shared/pdfParts';
import { drawn, expect, LANGS, openFiles, phoneOf, start, test, type Lang } from './helpers';

const theirs = (which: 'a' | 'b') => readFileSync(`tests/shared/theirs-${which}.pdf`);

async function openA(page: Page, lang: Lang) {
  await start(page, lang);
  await openFiles(page, lang, [{ name: 'theirs.pdf', bytes: theirs('a') }]);
  await drawn(page);
}

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

/** The file the app wrote last. */
async function written(page: Page) {
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  return parts.load(phoneOf(page).saved[0].bytes);
}

for (const lang of LANGS) {
  test(`a merged file keeps the second one’s layers, bookmarks, links and form (${lang})`, async ({
    page,
  }) => {
    await openA(page, lang);
    await press(page, /^(Pages|الصفحات)$/);
    phoneOf(page).next = [{ name: 'b.pdf', bytes: theirs('b') }];
    await press(page, /^(Merge a file|دمج ملف)/);
    await expect(page.getByRole('button', { name: /^(Page 6|صفحة 6)$/ })).toBeVisible();
    await press(page, /^(Back|Done|رجوع|تم)$/);
    await press(page, /^(Save|حفظ)/);
    const out = await written(page);
    expect(parts.layers(out)).toEqual([
      ['A layer', true],
      ['B layer', true],
    ]);
    expect(parts.bookmarks(out).find(([title]) => title === 'B chapter 2')?.[1]).toBe(5);
    expect(parts.links(out, 4).filter((target) => typeof target === 'string')).toEqual([]);
    // Beside the app's own record of what can still be changed.
    expect(parts.attachments(out).filter((name) => !name.startsWith('namat-'))).toEqual(['A.txt', 'B.txt']);
    expect(parts.form(out).order).toEqual(['totalA', 'totalB']);
    // Fields of the form, for other programs too.
    const names = out
      .getForm()
      .getFields()
      .map((field) => field.getName());
    expect(names).toEqual(['qtyA', 'totalA', 'qtyB', 'totalB']);
  });

  test(`extracted pages keep their layers and bookmarks, and nothing of the others (${lang})`, async ({
    page,
  }) => {
    await openA(page, lang);
    await press(page, /^(Tools|أدوات)$/);
    await press(page, /(Extract pages|استخراج صفحات)/);
    await page.getByRole('dialog').getByRole('textbox').fill('1');
    await press(page, /(Extract into a new file|استخراج إلى ملف جديد)/);
    const out = await written(page);
    expect(parts.layers(out)).toEqual([['A layer', true]]);
    expect(parts.bookmarks(out)).toEqual([['A chapter 1', 1]]);
    expect(parts.everything(out)).not.toContain('A page 2');
  });

  test(`extracted pages keep their form with what was typed into it (${lang})`, async ({ page }) => {
    await openA(page, lang);
    await drawn(page);
    await page.locator('[title$=": their tooltip"] input').fill('7');
    await press(page, /^(Tools|أدوات)$/);
    await press(page, /(Extract pages|استخراج صفحات)/);
    await page.getByRole('dialog').getByRole('textbox').fill('2');
    await press(page, /(Extract into a new file|استخراج إلى ملف جديد)/);
    const out = await written(page);
    expect(parts.form(out).fields).toEqual(['qtyA', 'totalA']);
    expect(out.getForm().getTextField('qtyA').getText()).toBe('7');
  });
}
