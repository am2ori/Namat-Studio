/**
 * The phones run the PDF writer in a worker that is ended after each job. What it writes is what it writes in the page,
 * which is still the way where no worker can be started: each document is built both ways and the files are compared.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import { protectPdfBytes } from '../../src/services/pdfWriter';
import { WORKER_FROM } from '../../src/services/writerHost';
import { arabicPdf } from '../arabicPdf';
import { button, drawn, expect, openFiles, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const fixture = (name: string) => fs.readFileSync(path.resolve('tests/fixtures', name));

async function plain(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([400, 300]).drawText(`page ${i}`, { x: 50, y: 150, font });
  return Buffer.from(await doc.save());
}

async function form(): Promise<Buffer> {
  const doc = await PDFDocument.load(await plain(2));
  const field = doc.getForm().createTextField('tenant');
  field.setText('a name');
  field.addToPage(doc.getPage(0), { x: 50, y: 60, width: 200, height: 24 });
  return Buffer.from(await doc.save());
}

/**
 * The same document with a picture of noise on its first page, which makes it large enough for the worker (small ones
 * are done in the page).
 */
async function heavy(bytes: Buffer): Promise<Buffer> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const side = Math.ceil(Math.sqrt(WORKER_FROM + 1024));
  const picture = doc.context.register(
    doc.context.stream(randomBytes(side * side), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: side,
      Height: side,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
  doc.getPage(0).node.setXObject(PDFName.of('Noise'), picture);
  return Buffer.from(await doc.save());
}

/** Every object of the file, packed ones unpacked, without what differs between two builds of the same: the times. */
async function content(bytes: Buffer): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  // Not the table of places: a time that packs a byte shorter moves everything after it.
  const objects = doc.context
    .enumerateIndirectObjects()
    .filter(([, object]) => !(object instanceof PDFRawStream && object.dict.toString().includes('/XRef')));
  return objects.map(([ref, object]) => {
    const text =
      object instanceof PDFRawStream
        ? `${object.dict.toString().replace(/\/Length \d+/, '')} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}`
        : object.toString();
    return `${ref.toString()} ${text
      .replace(/\(D:\d{14}[^)]*\)/g, '(D)')
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T')}`;
  });
}

/** Lets a test take the worker away, as a web view without one would. */
const canTakeWorkerAway = (page: Page) =>
  page.addInitScript(() => {
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('writerWorker') && (window as unknown as { __none?: boolean }).__none) {
          throw new Error('no worker here');
        }
        super(url, options);
      }
    };
  });

/** A copy of the document as it is now, without saving it: it can be built any number of times. */
async function copy(page: Page): Promise<Buffer> {
  const before = phoneOf(page).saved.length;
  await press(page, 'Tools');
  await press(page, 'Export');
  await press(page, 'Modified copy');
  await expect.poll(() => phoneOf(page).saved.length, { timeout: 60_000 }).toBe(before + 1);
  return phoneOf(page).saved.at(-1)!.bytes;
}

const DOCUMENTS: [string, () => Promise<Buffer>][] = [
  ['a plain file', () => plain(3)],
  ['a form', form],
  ['Arabic text', async () => arabicPdf([['عقد إيجار وحدة سكنية'], ['صفحة أخرى']], 'lines')],
  ['turned pages', async () => fixture('rotated-pages.pdf')],
  ['300 pages', () => plain(300)],
];

for (const [name, make] of DOCUMENTS) {
  test(`the worker writes ${name} as the page does`, async ({ page }) => {
    await canTakeWorkerAway(page);
    await start(page, 'en');
    await openFiles(page, 'en', [{ name: 'document.pdf', bytes: await heavy(await make()) }]);
    await drawn(page);
    await press(page, 'Fill & sign');
    await press(page, 'Check mark');
    await press(page, 'Done');

    const worker = page.waitForEvent('worker', (w) => w.url().includes('writerWorker'));
    const fromWorker = await copy(page);
    await worker;
    await page.evaluate(() => ((window as unknown as { __none: boolean }).__none = true));
    const fromPage = await copy(page);
    expect(await content(fromWorker)).toEqual(await content(fromPage));
  });
}

test('the worker saves a locked file that stays locked, and a file with a mark of ours', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const locked = Buffer.from(await protectPdfBytes(await heavy(await plain(2)), 'namat123'));
  await openFiles(page, 'en', [{ name: 'protected.pdf', bytes: locked }]);
  const worker = page.waitForEvent('worker', (w) => w.url().includes('writerWorker'));
  await page.getByRole('dialog').locator('input[type=password]').fill('namat123');
  await page.keyboard.press('Enter');
  await drawn(page);
  const change = async () => {
    await press(page, 'Fill & sign');
    await press(page, 'Check mark');
    await press(page, 'Done');
  };
  for (const saves of [1, 2]) {
    await change();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(() => phone.saved.length).toBe(saves);
  }
  await worker;
  const saved = phone.saved[1].bytes;
  await expect(PDFDocument.load(saved)).rejects.toThrow('encrypted');
  expect((await PDFDocument.load(saved, { password: 'namat123' })).getPageCount()).toBe(2);
});

test('a lighter copy is made in the worker, its pictures drawn by the page', async ({ page }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  // A large picture of noise that is shown on the page: it is made smaller.
  const doc = await PDFDocument.load(await plain(2));
  const side = Math.ceil(Math.sqrt(WORKER_FROM + 1024));
  const picture = doc.context.register(
    doc.context.flateStream(randomBytes(side * side), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: side,
      Height: side,
      ColorSpace: 'DeviceGray',
      BitsPerComponent: 8,
    })
  );
  doc.getPage(0).node.setXObject(PDFName.of('Noise'), picture);
  const bytes = Buffer.from(await doc.save());
  await openFiles(page, 'en', [{ name: 'document.pdf', bytes }]);
  await drawn(page);
  await press(page, 'Tools');
  await press(page, 'Smaller file');
  const worker = page.waitForEvent('worker', (w) => w.url().includes('writerWorker'));
  await press(page, 'Compress and save');
  await worker;
  await expect.poll(() => phone.saved.length, { timeout: 60_000 }).toBe(1);
  expect(phone.saved[0].bytes.length).toBeLessThan(bytes.length / 2);
  expect((await PDFDocument.load(phone.saved[0].bytes)).getPageCount()).toBe(2);
});
