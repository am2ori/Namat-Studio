/** A page of any size can be saved with a mark, and no canvas is larger than Safari can draw on. */
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { attachEditableMetadataToPdf } from '../../src/services/editablePdf';
import type { PdfAnnotation } from '../../src/types/pdf';
import { installFakeSavePicker, readSaves } from './helpers';
import { greenOn } from '../shared/pageLook';

const mark: PdfAnnotation = {
  id: 'green',
  pageNumber: 1,
  type: 'whiteout',
  x: 0.6,
  y: 0.2,
  width: 0.2,
  height: 0.1,
  color: '#00a000',
  backgroundColor: '#00a000',
  opacity: 1,
  strokeWidth: 1,
  createdAt: 1,
};

/** Notes the largest canvas that was drawn on. */
const watchCanvases = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __largest: number };
    w.__largest = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      w.__largest = Math.max(w.__largest, this.width * this.height);
      return (get as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof get;
  });

// Five metres square, and an A1 plan, where an iPhone's canvas already gives nothing at 2.5.
for (const [name, size] of [
  ['five metres', [14173, 14173]],
  ['A1', [1684, 2384]],
] as const) {
  test(`a mark on a page of ${name} is saved`, async ({ page }) => {
    const doc = await PDFDocument.create();
    doc.addPage([...size]);
    await attachEditableMetadataToPdf(
      doc,
      [mark],
      [],
      { enabled: true, text: 'draft', color: '#888888', opacity: 0.2, fontSize: 60, diagonal: true },
      { enabled: true, position: 'bottom-center', format: 'arabic' },
      { title: 'large', author: '', subject: '', keywords: '' }
    );
    await watchCanvases(page);
    await installFakeSavePicker(page);
    await page.goto('/');
    await page.setInputFiles('input[type=file][accept="application/pdf"]', {
      name: 'large.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(await doc.save()),
    });
    await page.locator('[data-annotation-id]').waitFor();
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await readSaves(page)).length, { timeout: 30_000 }).toBe(1);
    const green = (await greenOn(page, (await readSaves(page))[0]))!;
    expect(green.x).toBeCloseTo(0.7, 2);
    expect(green.y).toBeCloseTo(0.25, 2);
    expect(await page.evaluate(() => (window as unknown as { __largest: number }).__largest)).toBeLessThan(
      16_777_216
    );
  });
}
