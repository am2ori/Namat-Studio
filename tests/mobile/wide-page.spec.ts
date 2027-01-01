/**
 * A page much wider than the others does not make them small: it is drawn to their width. What is put on it goes to the
 * same place of the file as it would at any size.
 */
import { PDFDocument } from 'pdf-lib';
import { extractEditablePdfState } from '../../src/services/editablePdf';
import { button, drawn, expect, LANGS, openFiles, phoneOf, start, test, touch } from './helpers';
import type { Page } from '@playwright/test';

const A4: [number, number] = [595, 842];
const WIDE: [number, number] = [2384, 842];
const FIELD = { x: 1200, y: 420, width: 900, height: 120 };

async function documentOfThree() {
  const doc = await PDFDocument.create();
  doc.addPage(A4);
  const wide = doc.addPage(WIDE);
  doc.addPage(A4);
  doc.getForm().createTextField('answer').addToPage(wide, FIELD);
  return Buffer.from(await doc.save());
}

const sheet = (page: Page, n: number) => page.locator(`[data-page-number="${n}"]`).first();
const widths = async (page: Page) =>
  Promise.all([1, 2, 3].map(async (n) => (await sheet(page, n).boundingBox())!.width));

for (const lang of LANGS) {
  test(`a wide page fills the same width as the others, at every zoom (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'wide.pdf', bytes: await documentOfThree() }]);
    await drawn(page);
    const area = await page.getByTestId('reading-area').evaluate((el) => el.clientWidth);
    await expect.poll(async () => Math.min(...(await widths(page)))).toBeGreaterThan(area - 35);
    const fitted = await widths(page);
    expect(Math.max(...fitted) - Math.min(...fitted)).toBeLessThanOrEqual(1);
    expect(Math.max(...fitted)).toBeLessThanOrEqual(area);
    // Nothing hangs over.
    expect(await page.getByTestId('reading-area').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);

    // Zooming by hand multiplies all alike: Ctrl and the wheel, as a trackpad sends them.
    await page.evaluate(() =>
      window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -160, cancelable: true }))
    );
    await expect.poll(async () => (await widths(page))[0]).toBeGreaterThan(fitted[0] * 1.2);
    await expect
      .poll(async () => {
        const all = await widths(page);
        return Math.max(...all) - Math.min(...all);
      })
      .toBeLessThanOrEqual(2);
  });

  test(`a mark and an answer on the wide page are saved where they were put (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await start(page, lang);
    await openFiles(page, lang, [{ name: 'wide.pdf', bytes: await documentOfThree() }]);
    await drawn(page);
    await expect.poll(async () => (await widths(page))[1]).toBeGreaterThan(300);
    await drawn(page, 2);

    // The box of the field lies on the drawn page where it lies on the page of the file.
    const input = sheet(page, 2).locator('[title$=": answer"] input');
    const [paper, field] = [(await sheet(page, 2).boundingBox())!, (await input.boundingBox())!];
    expect((field.x - paper.x) / paper.width).toBeCloseTo(FIELD.x / WIDE[0], 1);
    expect((field.y - paper.y) / paper.height).toBeCloseTo(1 - (FIELD.y + FIELD.height) / WIDE[1], 1);
    await input.fill('yes');

    await button(page, 'توقيع وتعبئة', 'Fill & sign', lang).click();
    await button(page, 'نص', 'Text', lang).click();
    await sheet(page, 2).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const now = (await sheet(page, 2).boundingBox())!;
    await page.touchscreen.tap(now.x + now.width * 0.2, now.y + now.height * 0.3);
    await page.getByRole('dialog').getByRole('textbox').fill('here');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: lang === 'ar' ? 'تم' : 'Done' })
      .click();
    // Moved by a finger, by a tenth of the width of the page.
    await button(page, 'تحديد', 'Select', lang).click();
    const mark = (await page.locator('[data-testid="reading-area"] [data-annotation-id]').boundingBox())!;
    const from = { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2 };
    await (await touch(page)).drag(from, { x: from.x + now.width * 0.1, y: from.y });
    await button(page, 'تم', 'Done', lang).click();

    const before = phoneOf(page).saved.length;
    await page.getByRole('button', { name: /^(Save|حفظ)/ }).click();
    await expect.poll(() => phoneOf(page).saved.length).toBe(before + 1);
    const bytes = phoneOf(page).saved[before].bytes;

    expect((await PDFDocument.load(bytes)).getForm().getTextField('answer').getText()).toBe('yes');
    const marks = (await extractEditablePdfState(new Uint8Array(bytes)))!.envelope.annotations;
    expect(marks).toHaveLength(1);
    const [put] = marks;
    expect(put.pageNumber).toBe(2);
    // The tap is where the mark begins or its middle; after the drag, a tenth further, in parts of the file's page.
    expect(put.x).toBeLessThanOrEqual(0.31);
    expect(put.x + put.width).toBeGreaterThanOrEqual(0.29);
    expect(put.y).toBeLessThanOrEqual(0.31);
    expect(put.y + put.height).toBeGreaterThanOrEqual(0.29);
  });
}
