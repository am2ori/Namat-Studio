/** A file that is large for the phone: said once, at the first change, and nothing is refused. */
import { PDFDocument, PDFName } from 'pdf-lib';
import { button, drawn, expect, LANGS, openFiles, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

/** One page, and `megabytes` that nothing on it uses. */
async function heavy(megabytes: number) {
  const doc = await PDFDocument.create();
  doc.addPage([400, 500]).drawText('.', { x: 1, y: 1 });
  doc.catalog.set(
    PDFName.of('Padding'),
    doc.context.register(doc.context.stream(new Uint8Array(megabytes * 1024 * 1024)))
  );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

const said = {
  ar: 'هذا الملف كبير على هذا الجهاز',
  en: 'This file is large for this device',
};

const tick = async (page: Page, lang: 'ar' | 'en') => {
  await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
  await button(page, 'علامة صح', 'Check mark', lang).click();
  await button(page, 'تم', 'Done', lang).click();
};

for (const lang of LANGS) {
  test(`a large file is spoken of at its first change, once (${lang})`, async ({ page }) => {
    await start(page, lang);
    phoneOf(page).memory = 1.8 * 1024 ** 3; // a phone sold as 2 GB: 100 MB is its limit
    await openFiles(page, lang, [{ name: 'heavy.pdf', bytes: await heavy(101) }]);
    await drawn(page);
    const toast = page.getByTestId('toast');
    await expect(toast.filter({ hasText: said[lang] })).toHaveCount(0);
    await tick(page, lang);
    await expect(toast).toContainText(said[lang]);
    await expect(toast).toHaveCount(0, { timeout: 10_000 });
    await tick(page, lang);
    await expect(toast.filter({ hasText: said[lang] })).toHaveCount(0);
    expect(phoneOf(page).calls.filter((call) => call === 'deviceMemory')).toHaveLength(1);
  });
}

test('a phone with more memory is not told, and one that does not say counts 150 MB', async ({ page }) => {
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'heavy.pdf', bytes: await heavy(101) }]);
  await drawn(page);
  await tick(page, 'en');
  await expect.poll(() => phoneOf(page).calls).toContain('deviceMemory');
  await expect(page.getByTestId('toast').filter({ hasText: said.en })).toHaveCount(0);
});
