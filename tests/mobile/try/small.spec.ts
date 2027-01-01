/** Smaller faults in what is made. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { onDisk } from './tools';

test('a flattened copy of a form keeps the boxes of its empty fields', async ({ page }) => {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([600, 800]);
  doc.getForm().createTextField('name').addToPage(sheet, { x: 100, y: 500, width: 400, height: 100 });
  await start(page, 'en', 1, { waiting: [{ name: 'form.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Final flattened copy', exact: true }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const file = onDisk(phoneOf(page).saved[0].bytes);
  execFileSync('pdftoppm', ['-r', '36', '-gray', '-singlefile', file, file]);
  const pgm = readFileSync(`${file}.pgm`);
  const head = /^P5\s+\d+\s+\d+\s+255\s/.exec(pgm.subarray(0, 32).toString('latin1'))!;
  // The box has a black line around it.
  expect(pgm.subarray(head[0].length).some((grey) => grey < 100)).toBe(true);
});
