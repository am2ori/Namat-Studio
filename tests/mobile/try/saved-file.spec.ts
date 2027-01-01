/** What is saved: marks where they were put, and nothing of the file changed that the person did not change. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { onDisk } from './tools';

async function onePage(change: (doc: PDFDocument) => void = () => {}) {
  const doc = await PDFDocument.create();
  doc.addPage([600, 800]).drawText('.', { x: 1, y: 1, font: await doc.embedFont(StandardFonts.Helvetica) });
  change(doc);
  return Buffer.from(await doc.save());
}

async function checkMarkAndSave(page: Page, bytes: Buffer, password?: string) {
  await start(page, 'en', 1, { waiting: [{ name: 'file.pdf', bytes }] });
  if (password) {
    await page.getByTestId('password-input').fill(password);
    await page.getByTestId('password-submit').click();
  }
  await drawn(page);
  await page.getByRole('button', { name: 'Fill & sign', exact: true }).click();
  await page.getByRole('button', { name: 'Check mark', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: /^Save/ }).click();
}

/** Where the green of the check mark is on the saved page as `pdftoppm` draws it, as parts of its size. */
function greenAt(bytes: Buffer) {
  const file = onDisk(bytes);
  execFileSync('pdftoppm', ['-r', '36', '-f', '1', '-singlefile', '-cropbox', file, file]);
  const ppm = readFileSync(`${file}.ppm`);
  const head = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0, 32).toString('latin1'))!;
  const [width, height] = [Number(head[1]), Number(head[2])];
  const found: [number, number][] = [];
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = ppm.subarray(head[0].length + i * 3, head[0].length + i * 3 + 3);
    if (g > r + 50 && g > b + 20) found.push([(i % width) / width, Math.floor(i / width) / height]);
  }
  const mean = (at: 0 | 1) => found.reduce((sum, p) => sum + p[at], 0) / found.length;
  return found.length ? [mean(0), mean(1)] : null;
}

for (const [name, change] of [
  ['a crop box away from the corner', (d: PDFDocument) => d.getPage(0).setCropBox(150, 200, 450, 600)],
  ['a media box away from 0,0', (d: PDFDocument) => d.getPage(0).setMediaBox(1000, -500, 600, 800)],
] as const) {
  test(`a mark is saved where it was put: ${name}`, async ({ page }) => {
    await checkMarkAndSave(page, await onePage(change));
    await expect.poll(() => phoneOf(page).saved.length).toBe(1);
    // It was put in the middle of what is seen of the page.
    const at = greenAt(phoneOf(page).saved[0].bytes);
    expect(at, 'the mark is on the page').not.toBeNull();
    expect(Math.abs(at![0] - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(at![1] - 0.5)).toBeLessThan(0.04);
  });
}

test('a page five metres wide can be saved with a mark', async ({ page, errors }) => {
  const doc = await PDFDocument.create();
  doc.addPage([14173, 14173]).drawText('.', { x: 1, y: 1 });
  await checkMarkAndSave(page, Buffer.from(await doc.save()));
  await expect.poll(() => phoneOf(page).saved.length, { timeout: 30_000 }).toBe(1);
  errors.length = 0;
});

test('saving a file with a password keeps what may be done with it', async ({ page }) => {
  const plain = onDisk(await onePage());
  execFileSync('qpdf', ['--encrypt', 'open-me', 'owner', '256', '--', plain, `${plain}.locked`]);
  await checkMarkAndSave(page, readFileSync(`${plain}.locked`), 'open-me');
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const out = onDisk(phoneOf(page).saved[0].bytes);
  const may = execFileSync('qpdf', ['--password=open-me', '--show-encryption', out], { encoding: 'utf8' });
  expect(may).toContain('print high resolution: allowed');
  expect(may).toContain('extract for any purpose: allowed');
});

test('a signed file is not written over without a word', async ({ page }) => {
  // The smallest form of a signature field with a value: enough to know that the file is signed.
  const signed = await onePage((d) => {
    const value = d.context.register(
      d.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 0, 0, 0] })
    );
    const field = d.context.register(
      d.context.obj({ FT: 'Sig', V: value, Type: 'Annot', Subtype: 'Widget', Rect: [0, 0, 0, 0] })
    );
    d.getPage(0).node.addAnnot(field);
    d.catalog.set(PDFName.of('AcroForm'), d.context.obj({ Fields: [field], SigFlags: 3 }));
  });
  await checkMarkAndSave(page, signed);
  // Either a question before anything is written, or a copy under another name; never silently over the signed one.
  await expect(page.getByTestId('confirm-dialog')).toBeVisible({ timeout: 8000 });
  expect(phoneOf(page).saved).toHaveLength(0);
});
