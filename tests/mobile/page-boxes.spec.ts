/** On a phone too, a mark is saved where it was put, whatever part of the page is the one that is seen. */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { greenOn } from '../shared/pageLook';
import { button, drawn, expect, openFiles, phoneOf, start, test } from './helpers';

for (const [name, change] of [
  ['a crop box away from the corner', (d: PDFDocument) => d.getPage(0).setCropBox(150, 200, 450, 600)],
  ['a media box away from 0,0', (d: PDFDocument) => d.getPage(0).setMediaBox(1000, -500, 600, 800)],
] as const) {
  test(`a check mark is saved where it was put: ${name}`, async ({ page }) => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]).drawText('.', { x: 1, y: 1, font: await doc.embedFont(StandardFonts.Helvetica) });
    change(doc);
    await start(page, 'en');
    await openFiles(page, 'en', [{ name: 'file.pdf', bytes: Buffer.from(await doc.save()) }]);
    await drawn(page);
    for (const step of ['Fill & sign', 'Check mark', 'Done']) await button(page, step, step, 'en').click();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(() => phoneOf(page).saved.length).toBe(1);
    // It was put in the middle of what is seen of the page.
    const green = await greenOn(page, phoneOf(page).saved[0].bytes);
    expect(green, 'the mark is on the page').not.toBeNull();
    expect(Math.abs(green!.x - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(green!.y - 0.5)).toBeLessThan(0.04);
  });
}
