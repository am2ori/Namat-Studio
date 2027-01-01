/** What is added with a button does not lie on the middle of what is there. */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, start, test } from './helpers';

for (const lang of LANGS) {
  test(`a new mark does not land on the middle of the one before (${lang})`, async ({ page }) => {
    const button = (arabic: string, english: string) =>
      page.getByRole('button', { name: lang === 'ar' ? arabic : english, exact: true });
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    await start(page, lang, 1, { waiting: [{ name: 'a.pdf', bytes: Buffer.from(await doc.save()) }] });
    await drawn(page);
    await button('توقيع وتعبئة', 'Fill & sign').click();
    await button('ختم', 'Stamp').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: lang === 'ar' ? /مُـعـتـمَـد/ : /APPROVED/ })
      .click();
    await button('علامة صح', 'Check mark').click();
    await button('علامة خطأ', 'Cross mark').click();
    const marks = page.locator('[data-testid="reading-area"] [data-annotation-id]');
    await expect(marks).toHaveCount(3);
    const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
    const middles = await marks.evaluateAll((all) =>
      all.map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })
    );
    for (const [i, one] of middles.entries()) {
      for (const other of middles.slice(i + 1)) {
        const apart = Math.max(
          Math.abs(one.x - other.x) / sheet.width,
          Math.abs(one.y - other.y) / sheet.height
        );
        expect(apart).toBeGreaterThan(0.01);
      }
    }
  });
}
