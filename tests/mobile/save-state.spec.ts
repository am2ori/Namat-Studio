/** The words under the file's name: "Saved" only for what was written from here and not changed since. */
import type { Page } from '@playwright/test';
import { drawn, expect, LANGS, openSample, phoneOf, start, test, type Lang } from './helpers';

const WORDS: Record<Lang, { none: string; unsaved: string; saved: string }> = {
  ar: { none: 'بلا تعديلات', unsaved: 'تعديلات غير محفوظة', saved: 'محفوظ' },
  en: { none: 'No changes', unsaved: 'Unsaved changes', saved: 'Saved' },
};

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();
const state = (page: Page) => page.getByTestId('save-state');
const save = (page: Page) => press(page, /^(Save|حفظ)/);
const heading = (page: Page) => page.getByRole('heading', { level: 1 }).getByRole('button');

async function mark(page: Page) {
  await press(page, /^(Fill & sign|توقيع وتعبئة)$/);
  await press(page, /^(Check mark|علامة صح)$/);
  await press(page, /^(Done|تم)$/);
}
async function step(page: Page, which: RegExp) {
  await press(page, /^(Fill & sign|توقيع وتعبئة)$/);
  await press(page, which);
  await press(page, /^(Done|تم)$/);
}
async function fromExport(page: Page, row: RegExp) {
  await press(page, /^(Tools|أدوات)$/);
  await press(page, /^(Export|تصدير)/);
  await press(page, row);
}

for (const lang of LANGS) {
  test(`"Saved" stands only after a save of the document itself (${lang})`, async ({ page, samples }) => {
    const words = WORDS[lang];
    const said = async (text: string) => {
      await expect(state(page)).toHaveText(text);
      // What a screen reader says of the name follows.
      await expect(heading(page)).toHaveAccessibleName(new RegExp(text));
    };
    await start(page, lang);
    const phone = phoneOf(page);
    await openSample(page, lang, samples, 'fixture.pdf');
    await said(words.none);

    // Neither a share nor a copy keeps the document anywhere.
    await press(page, /^(Share|مشاركة)$/);
    await expect.poll(() => phone.shared.length).toBe(1);
    await said(words.none);
    await fromExport(page, /^(Modified copy|نسخة معدّلة)/);
    await expect.poll(() => phone.saved.length).toBe(1);
    await expect(page.getByTestId('toast')).toBeVisible();
    await said(words.none);

    // A cancelled save leaves it as it was.
    await mark(page);
    await said(words.unsaved);
    phone.faults.overwrite = 'not-writable';
    phone.faults.saveAs = 'cancelled';
    await save(page);
    await expect.poll(() => phone.calls.filter((call) => call === 'saveAs').length).toBe(2);
    await said(words.unsaved);
    // Taken back by hand it is the file as it was opened, which nobody saved.
    await step(page, /^(Undo|تراجع)$/);
    await said(words.none);

    delete phone.faults.overwrite;
    delete phone.faults.saveAs;
    await mark(page);
    await save(page);
    await said(words.saved);
    await mark(page);
    await said(words.unsaved);
    await step(page, /^(Undo|تراجع)$/);
    await said(words.saved);

    // A share after that takes nothing away, and opened anew it is only opened.
    await press(page, /^(Share|مشاركة)$/);
    await expect.poll(() => phone.shared.length).toBe(2);
    await said(words.saved);
    await page.reload();
    await page.locator('main li > button').first().click();
    await drawn(page);
    await said(words.none);
  });
}
