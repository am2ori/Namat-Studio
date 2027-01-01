/**
 * What the app changes in a file of another program that nobody asked it to change. `theirs-a.pdf` and `theirs-b.pdf`
 * are made by hand (three pages each): bookmarks, page labels, named destinations, links, a layer, an attachment,
 * comments, a form with scripts and a calculated total, tags, a title and author of their own, and on page 1 a line
 * ("HIDDEN A" or "HIDDEN B") in a layer that is switched off.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { onDisk } from './tools';

const theirs = (which: 'a' | 'b') => readFileSync(`tests/mobile/try/theirs-${which}.pdf`);
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).first();
const json = (file: string, key: string) =>
  JSON.parse(execFileSync('qpdf', ['--json', `--json-key=${key}`, file], { encoding: 'utf8' }));

async function open(page: Page, bytes: Buffer) {
  await start(page, 'en', 1, { waiting: [{ name: 'theirs.pdf', bytes }] });
  await drawn(page);
}

/** The file the app wrote last, on disk. */
async function written(page: Page) {
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  return onDisk(phoneOf(page).saved[0].bytes);
}

async function tool(page: Page, name: RegExp) {
  await button(page, 'Tools').click();
  await button(page, name).click();
}

const fieldsOf = (file: string) =>
  (json(file, 'acroform').acroform.fields as { fullname: string }[]).map((f) => f.fullname);
const bookmarks = (file: string) =>
  (json(file, 'outlines').outlines as { title: string }[]).map((o) => o.title);

test('a mark and a save leave title, subject, keywords and creator as they were', async ({ page }) => {
  await open(page, theirs('a'));
  await button(page, 'Fill & sign').click();
  await button(page, 'Check mark').click();
  await button(page, 'Done').click();
  await button(page, /^Save/).click();
  const info = execFileSync('pdfinfo', [await written(page)], { encoding: 'utf8' });
  for (const words of ['Their own title A', 'Their subject', 'their, keywords', 'Their program'])
    expect.soft(info.toLowerCase()).toContain(words.toLowerCase());
});

test('"Smaller file" leaves the form to be filled in', async ({ page }) => {
  // With a picture large enough that there is something to shrink.
  const picture = await page.goto('about:blank').then(() =>
    page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 2000;
      const context = canvas.getContext('2d')!;
      const data = context.createImageData(canvas.width, canvas.height);
      for (let i = 0; i < data.data.length; i++) data.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
      context.putImageData(data, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.95);
    })
  );
  const doc = await PDFDocument.load(theirs('a'), { updateMetadata: false });
  doc.getPage(2).drawImage(await doc.embedJpg(picture), { x: 100, y: 100, width: 200, height: 250 });
  await open(page, Buffer.from(await doc.save()));
  await tool(page, /Smaller file/);
  await button(page, 'Compress and save').click();
  expect(fieldsOf(await written(page))).toEqual(['qtyA', 'totalA']);
});

test('extracted pages keep their form, and the links among them', async ({ page }) => {
  await open(page, theirs('a'));
  await tool(page, /Extract pages/);
  await page.getByLabel(/Pages or ranges/).fill('1-3');
  await button(page, 'Extract into a new file').click();
  const out = await written(page);
  expect.soft(fieldsOf(out)).toEqual(['qtyA', 'totalA']);
  expect.soft(bookmarks(out)).toHaveLength(3);
  // The link of page 1 that goes by a name: the name must still lead somewhere.
  const raw = execFileSync('qpdf', ['--qdf', '--object-streams=disable', out, '-'], { encoding: 'latin1' });
  expect.soft(raw.match(/\(namedA\)/g)?.length ?? 0, 'the link and the name it goes by').toBeGreaterThan(1);
});

test('a merged file keeps the second one’s bookmarks, attachments, links and sums', async ({ page }) => {
  await open(page, theirs('a'));
  await button(page, 'Pages').click();
  phoneOf(page).next = [{ name: 'b.pdf', bytes: theirs('b') }];
  await button(page, 'Merge a file').click();
  await expect(button(page, 'Page 6')).toBeVisible();
  await button(page, /^(Back|Done)/).click();
  await button(page, /^Save/).click();
  const out = await written(page);
  expect.soft(bookmarks(out)).toContain('B chapter 1');
  expect.soft(execFileSync('qpdf', ['--list-attachments', out], { encoding: 'utf8' })).toContain('B.txt');
  const raw = execFileSync('qpdf', ['--qdf', '--object-streams=disable', out, '-'], { encoding: 'latin1' });
  expect.soft(raw.match(/\(namedB\)/g)?.length ?? 0, 'the link and the name it goes by').toBeGreaterThan(1);
  const order = (await PDFDocument.load(readFileSync(out))).catalog.toString();
  expect.soft(order).toContain('/AcroForm');
  expect.soft(raw.split('/CO [')[1]?.split(']')[0].match(/R/g)?.length).toBe(2);
});

/** What a page shows, as poppler reads it: a layer that is off is not in it. */
const shown = (file: string, page: number) =>
  execFileSync('pdftotext', ['-f', String(page), '-l', String(page), file, '-'], { encoding: 'utf8' });

test('a layer that is switched off stays unseen in extracted pages', async ({ page }) => {
  expect(shown('tests/mobile/try/theirs-a.pdf', 1)).not.toContain('HIDDEN');
  await open(page, theirs('a'));
  await tool(page, /Extract pages/);
  await page.getByLabel(/Pages or ranges/).fill('1');
  await button(page, 'Extract into a new file').click();
  expect(shown(await written(page), 1)).not.toContain('HIDDEN');
});

test('a layer that is switched off stays unseen in a merged file', async ({ page }) => {
  await open(page, theirs('a'));
  await button(page, 'Pages').click();
  phoneOf(page).next = [{ name: 'b.pdf', bytes: theirs('b') }];
  await button(page, 'Merge a file').click();
  await expect(button(page, 'Page 6')).toBeVisible();
  await button(page, /^(Back|Done)/).click();
  await button(page, /^Save/).click();
  expect(shown(await written(page), 4)).not.toContain('HIDDEN');
});

test('a merged file keeps the second one’s fields as fields, for other programs too', async ({ page }) => {
  await open(page, theirs('a'));
  await button(page, 'Pages').click();
  phoneOf(page).next = [{ name: 'b.pdf', bytes: theirs('b') }];
  await button(page, 'Merge a file').click();
  await expect(button(page, 'Page 6')).toBeVisible();
  await button(page, /^(Back|Done)/).click();
  await button(page, /^Save/).click();
  // Read from the form itself: qpdf also lists boxes that the form does not know, and warns.
  const doc = await PDFDocument.load(readFileSync(await written(page)));
  const names = doc
    .getForm()
    .getFields()
    .map((field) => field.getName());
  expect(names).toEqual(expect.arrayContaining(['qtyB', 'totalB']));
});
