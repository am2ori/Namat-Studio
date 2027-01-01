/** On a phone too, the hint of a tall empty field stands whole. */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, LANGS, start, test } from './helpers';

for (const lang of LANGS) {
  test(`the hint of an empty field is whole (${lang})`, async ({ page }) => {
    const doc = await PDFDocument.create();
    const field = doc.getForm().createTextField('tall');
    field.enableMultiline();
    field.addToPage(doc.addPage([595, 842]), { x: 60, y: 600, width: 250, height: 90 });
    await start(page, lang, 1, { waiting: [{ name: 'f.pdf', bytes: Buffer.from(await doc.save()) }] });
    await drawn(page);
    const box = page.locator('[data-testid="reading-area"] textarea');
    await expect(box).toHaveAttribute('placeholder', /\.\.\./);
    // One line: nothing of it wraps below.
    expect(
      await box.evaluate((e: HTMLTextAreaElement) => {
        const context = document.createElement('canvas').getContext('2d')!;
        const style = getComputedStyle(e);
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return context.measureText(e.placeholder).width <= e.clientWidth - 2 * parseFloat(style.paddingLeft);
      })
    ).toBe(true);
  });
}
