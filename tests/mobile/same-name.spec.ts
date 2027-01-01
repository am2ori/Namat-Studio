/** Two files of one name can be told apart, among the recent ones and among the open ones. */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, openFiles, start, test } from './helpers';

const pdf = async (pages: number) => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([300, 400]);
  return Buffer.from(await doc.save());
};

for (const lang of LANGS) {
  test(`two files called the same are told apart (${lang})`, async ({ page }) => {
    await start(page, lang);
    await openFiles(page, lang, [
      { name: 'report.pdf', bytes: await pdf(1) },
      { name: 'report.pdf', bytes: await pdf(40) },
    ]);
    await drawn(page);
    await page.getByRole('heading', { level: 1 }).getByRole('button').click();
    const closes = page.getByRole('button', { name: lang === 'ar' ? /^إغلاق report/ : /^Close report/ });
    await expect(closes).toHaveCount(2);
    const names = await closes.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(new Set(names).size).toBe(2);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: lang === 'ar' ? 'العودة إلى الملفات' : 'Back to files' }).click();
    const apart = page.getByTestId('told-apart');
    await expect(apart).toHaveCount(2);
    const said = await apart.allTextContents();
    expect(new Set(said).size).toBe(2);
    expect(said.join()).toMatch(/KB/);
  });
}
