/** On a phone too: pages taken out by another program take our marks along. */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { attachEditableMetadataToPdf, extractEditablePdfState } from '../../src/services/editablePdf';
import { button, drawn, expect, openFiles, phoneOf, start, test } from './helpers';

test('another program took the first page out: a check mark stays on its page', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++)
    doc.addPage([595, 842]).drawText(`Leaf ${i}`, { x: 60, y: 760, size: 30, font });
  const mark = { x: 0.6, y: 0.2, width: 0.2, height: 0.1, opacity: 1, strokeWidth: 1, createdAt: 1 };
  await attachEditableMetadataToPdf(
    doc,
    [{ ...mark, id: 'green', pageNumber: 2, type: 'whiteout', color: '#00a000' }],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'arabic' },
    { title: 'moved', author: '', subject: '', keywords: '' }
  );
  doc.removePage(0);
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'moved.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  for (const step of ['Fill & sign', 'Check mark', 'Done']) await button(page, step, step, 'en').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const read = (await extractEditablePdfState(new Uint8Array(phoneOf(page).saved[0].bytes)))!;
  expect(read.envelope.annotations.find((a) => a.id === 'green')!.pageNumber).toBe(1);
});
