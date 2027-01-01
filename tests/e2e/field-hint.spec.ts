import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

/** Low, narrow and tall boxes, of one line and of several. */
async function boxes() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const form = doc.getForm();
  const at = (name: string, y: number, width: number, height: number, multiline = false) => {
    const field = form.createTextField(name);
    if (multiline) field.enableMultiline();
    field.addToPage(page, { x: 60, y, width, height });
  };
  at('wide', 760, 250, 24);
  at('low', 730, 250, 11);
  at('narrow', 690, 50, 24);
  at('sliver', 660, 18, 24);
  at('tall', 560, 250, 70, true);
  at('tall-narrow', 420, 90, 120, true);
  at('huge', 200, 250, 200, true);
  return Buffer.from(await doc.save());
}

for (const lang of ['ar', 'en']) {
  test(`the hint of an empty field is whole or not there (${lang})`, async ({ page }) => {
    await page.addInitScript((l) => localStorage.setItem('namat_lang', l), lang);
    await page.goto('/');
    await page.setInputFiles('input[type=file][accept="application/pdf"]', {
      name: 'boxes.pdf',
      mimeType: 'application/pdf',
      buffer: await boxes(),
    });
    const fields = page.locator('[data-page-number="1"] :is(input[type=text], textarea)');
    await expect(fields).toHaveCount(7);
    await page.evaluate(() => document.fonts.ready);
    const seen = await fields.evaluateAll((all) =>
      all.map((element) => {
        const box = element as HTMLInputElement;
        const style = getComputedStyle(box);
        const context = document.createElement('canvas').getContext('2d')!;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return {
          hint: box.placeholder,
          needs: context.measureText(box.placeholder).width,
          has:
            box.offsetWidth -
            parseFloat(style.borderLeftWidth) -
            parseFloat(style.borderRightWidth) -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight),
          line: parseFloat(style.fontSize) * 1.2,
          high: box.clientHeight,
        };
      })
    );
    for (const box of seen.filter((b) => b.hint)) {
      expect.soft(box.needs).toBeLessThanOrEqual(box.has);
      expect.soft(box.line).toBeLessThanOrEqual(box.high);
    }
    // All but the sliver have room for it.
    expect(seen.filter((b) => b.hint).length).toBeGreaterThanOrEqual(5);
  });
}
