import { test, expect } from '@playwright/test';
import { PDFDocument, PDFArray, PDFRawStream, PDFStream } from 'pdf-lib';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';

async function contentStreamBytes(pdf: Buffer): Promise<number> {
  const doc = await PDFDocument.load(pdf);
  let total = 0;
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    const refs = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    for (const ref of refs) {
      const stream = doc.context.lookup(ref);
      if (stream instanceof PDFRawStream || stream instanceof PDFStream) total += stream.getContents().length;
    }
  }
  return total;
}

test.describe('saving over the original more than once', () => {
  test('keeps the edits editable and never stamps the watermark / page numbers twice', async ({ page }) => {
    await installFakeSavePicker(page);
    await openPdf(page, await makeSamplePdf(3));

    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    const boxes = page.locator('input[type=checkbox]');
    await boxes.nth(0).check(); // watermark
    await page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية').fill('DRAFT COPY');
    await boxes.nth(1).check(); // page numbers

    const save = page.getByRole('button', { name: 'حفظ فوق الملف الأصلي (Ctrl+S)' });
    for (let i = 0; i < 3; i++) {
      await save.click();
      await expect.poll(async () => (await readSaves(page)).length).toBe(i + 1);
    }

    const saves = await readSaves(page);
    const sizes = await Promise.all(saves.map(contentStreamBytes));
    expect(sizes[0]).toBeGreaterThan(0); // we really measured something
    // Saving the same state again must produce the same page content, not an ever-growing pile of stamps.
    expect(sizes[1]).toBe(sizes[0]);
    expect(sizes[2]).toBe(sizes[0]);

    // The settings are still on screen after saving: the user can keep editing.
    await expect(boxes.nth(0)).toBeChecked();
    await expect(boxes.nth(1)).toBeChecked();
    await expect(page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية')).toHaveValue('DRAFT COPY');
  });
});
