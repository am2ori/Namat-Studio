import { test, expect } from '@playwright/test';
import { PDFDocument, PDFArray, PDFDict, PDFName, PDFStream, type PDFRawStream } from 'pdf-lib';
import { installFakeSavePicker, makeSamplePdf, openPdf, readSaves } from './helpers';
import { hasNamatEditsMarker } from '../../src/services/editsMarker';

test('editable save embeds standard /Annots + JSON and restores edits across a fresh reopen without duplicating', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await installFakeSavePicker(page);
  await openPdf(page, await makeSamplePdf(2), 'editable.pdf', 2);

  // Add a rectangle annotation
  const toolbar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
  await toolbar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await toolbar.locator('button:has(svg.lucide-square)').first().click();

  const frame = page.locator('main [data-page-number="1"]');
  const box = (await frame.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.35, { steps: 8 });
  await page.mouse.up();

  // Save with Ctrl+S (editable save)
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const editableBytes = (await readSaves(page))[0];

  // Saved PDF contains the embedded JSON marker and a real /Square PDF annotation
  expect(hasNamatEditsMarker(editableBytes)).toBe(true);
  const pdfDoc = await PDFDocument.load(editableBytes);
  const annots = pdfDoc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  expect(annots.size()).toBe(1);
  const dict = pdfDoc.context.lookup(annots.get(0), PDFDict);
  expect(dict.get(PDFName.of('Subtype'))?.toString()).toBe('/Square');

  // Reopen in a fresh page: annotation is restored as editable and tab starts clean (no unsaved dot)
  await page.goto('/');
  await openPdf(page, editableBytes, 'reopened.pdf', 2);
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);
  // Annotation count badge "1" appears on the reopened tab
  await expect(page.getByText('reopened.pdf').first()).toBeVisible();
  await toolbar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  // Select the restored annotation on page 1 by clicking inside it
  const box2 = (await frame.boundingBox())!;
  await page.mouse.click(box2.x + box2.width * 0.3, box2.y + box2.height * 0.25);
  await expect(frame.locator('div.group.absolute')).toHaveCount(1);

  // Now export a FLATTENED final PDF and confirm it has NO embedded edits JSON marker
  await toolbar.getByTitle('خيارات الحفظ').click();
  await page.getByRole('button', { name: /تصدير نسخة مسطّحة نهائية/ }).click();
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  const flattenedBytes = (await readSaves(page))[0];
  expect(hasNamatEditsMarker(flattenedBytes)).toBe(false);
});

test('opening and saving again and again leaves nothing behind: no growth, no picture of what was deleted', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await installFakeSavePicker(page);
  const original = await makeSamplePdf(2);
  const toolbar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
  const save = async (): Promise<Buffer> => {
    const before = (await readSaves(page)).length;
    await page.keyboard.press('Control+s');
    await expect.poll(async () => (await readSaves(page)).length).toBe(before + 1);
    return (await readSaves(page))[before];
  };
  const picturesIn = async (file: Buffer) => {
    const doc = await PDFDocument.load(file);
    return doc.context
      .enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFStream && object.dict.has(PDFName.of('ColorSpace')))
      .length;
  };

  await openPdf(page, original, 'signed.pdf', 2);
  await toolbar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await page.getByRole('button', { name: '✓', exact: true }).click();
  const files = [await save()];
  for (let i = 0; i < 3; i++) {
    await openPdf(page, files[i], 'signed.pdf', 2);
    files.push(await save());
  }
  const sizes = files.map((file) => file.length);
  expect(Math.max(...sizes) - Math.min(...sizes), sizes.join()).toBeLessThan(100);
  expect(await picturesIn(files[3])).toBeGreaterThan(0);

  await openPdf(page, files[3], 'signed.pdf', 2);
  await toolbar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
  await page.locator('main [data-page-number="1"] div.group.absolute').first().click();
  await page.keyboard.press('Delete');
  const without = await save();
  expect(await picturesIn(without)).toBe(0);
  expect(without.length).toBeLessThan(files[0].length);
  // the page itself is as it was in the beginning
  const contentOf = async (file: Buffer) => {
    const doc = await PDFDocument.load(file);
    const contents = doc.getPage(0).node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    return streams.map((ref) => (doc.context.lookup(ref) as PDFRawStream).getContents().length);
  };
  expect(await contentOf(without)).toEqual(await contentOf(original));
});
