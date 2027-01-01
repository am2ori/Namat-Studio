/** Page numbers speak the language of the interface when they are switched on; any of the three can be chosen. */
import { button, expect, LANGS, openFiles, openSample, phoneOf, start, test } from './helpers';

for (const lang of LANGS) {
  test(`page numbers in the words of the interface, and as chosen in the saved file (${lang})`, async ({
    page,
    samples,
  }) => {
    await start(page, lang);
    await openSample(page, lang, samples);
    const first = page.locator('[data-testid="reading-area"] [data-page-number="1"]');
    const [own, other] = ['صفحة 1 من 4', 'Page 1 of 4'].sort(() => (lang === 'ar' ? 0 : -1));
    await button(page, 'أدوات', 'Tools', lang).click();
    await button(page, 'ترقيم الصفحات', 'Page numbers', lang).click();
    const sheet = page.getByRole('dialog').last();
    await sheet.getByRole('switch').click();
    await expect(first).toContainText(own);
    await expect(sheet.getByRole('button', { name: own.replace('4', '5') })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await sheet.getByRole('button', { name: other.replace('4', '5') }).click();
    await expect(first).toContainText(other);
    while (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
    await expect.poll(() => phoneOf(page).saved.length).toBe(1);
    await openFiles(page, lang, [{ name: 'again.pdf', bytes: phoneOf(page).saved[0].bytes }]);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('again');
    await expect(first).toContainText(other);
  });
}
