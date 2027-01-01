/** Marks are saved where they were put, whatever part of a page is the one that is seen. */
import { PDFArray, PDFDict, PDFDocument, PDFName, degrees } from 'pdf-lib';
import { expect, test } from '@playwright/test';
import { attachEditableMetadataToPdf, viewBoxOf } from '../../src/services/editablePdf';
import type { PdfAnnotation } from '../../src/types/pdf';
import { installFakeSavePicker, readSaves } from './helpers';
import { greenOn, placeOnScreen } from '../shared/pageLook';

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

const BOXES = {
  'a crop box away from the corner': (d: PDFDocument) => d.getPage(0).setCropBox(150, 200, 450, 600),
  'a media box away from 0,0': (d: PDFDocument) => d.getPage(0).setMediaBox(1000, -500, 600, 800),
  'a crop box larger than the media box': (d: PDFDocument) => d.getPage(0).setCropBox(-100, 300, 900, 900),
  'boxes taken from the parent': (d: PDFDocument) => {
    const leaf = d.getPage(0).node;
    const parent = leaf.Parent()!;
    parent.set(PDFName.of('MediaBox'), d.context.obj([100, 100, 700, 900]));
    parent.set(PDFName.of('CropBox'), d.context.obj([200, 150, 500, 650]));
    leaf.delete(PDFName.of('MediaBox'));
  },
};

for (const [name, change] of Object.entries(BOXES)) {
  for (const turn of [0, 90, 180, 270]) {
    test(`a mark stays where it was put: ${name}, turned ${turn}`, async ({ page }) => {
      const doc = await PDFDocument.create();
      doc.addPage([600, 800]);
      change(doc);
      doc.getPage(0).setRotation(degrees(turn));
      await attachEditableMetadataToPdf(
        doc,
        [mark],
        [],
        { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
        { enabled: false, position: 'bottom-center', format: 'arabic' },
        { title: 'boxes', author: '', subject: '', keywords: '' }
      );
      await installFakeSavePicker(page);
      await page.goto('/');
      await page.setInputFiles('input[type=file][accept="application/pdf"]', {
        name: 'boxes.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from(await doc.save()),
      });
      await page.locator('[data-annotation-id]').waitFor();
      await page.keyboard.press('Control+s');
      await expect.poll(async () => (await readSaves(page)).length).toBe(1);
      const saved = (await readSaves(page))[0];
      const green = (await greenOn(page, saved))!;
      expect(green, 'the mark is on the page').not.toBeNull();
      expect(green.x).toBeCloseTo(0.7, 2);
      expect(green.y).toBeCloseTo(0.25, 2);
      expect(green.share).toBeCloseTo(0.02, 2);
      // The note for other readers lies on the drawing.
      const back = await PDFDocument.load(saved);
      const page0 = back.getPage(0);
      const note = page0.node.Annots()!.lookup(0, PDFDict);
      const rect = note.lookup(PDFName.of('Rect'), PDFArray).asRectangle();
      const box = viewBoxOf(page0);
      expect(rect.x).toBeGreaterThanOrEqual(box.x);
      expect(rect.y).toBeGreaterThanOrEqual(box.y);
      expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width + 0.01);
      expect(rect.y + rect.height).toBeLessThanOrEqual(box.y + box.height + 0.01);
      // Where it is drawn, as PDF.js places it.
      const shown = await placeOnScreen(page, saved);
      expect(shown.x).toBeCloseTo(0.7, 2);
      expect(shown.y).toBeCloseTo(0.25, 2);
      // As large a share of the seen part as on the screen.
      expect((rect.width * rect.height) / (box.width * box.height)).toBeCloseTo(0.02, 3);
    });
  }
}
