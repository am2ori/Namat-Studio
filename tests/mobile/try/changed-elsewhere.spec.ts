/** A file saved here, changed in another program, then opened and saved here again: our marks stay on their pages. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { onDisk } from './tools';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** Three pages, a green check mark made here on the second one, saved. */
async function ours(page: Page) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++)
    doc.addPage([595, 842]).drawText(`Leaf ${i}`, { x: 60, y: 760, size: 30, font });
  await start(page, 'en', 1, { waiting: [{ name: 'doc.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
  await button(page, 'Pages').click();
  await button(page, 'Page 2').click();
  await page.waitForTimeout(1000);
  await button(page, 'Fill & sign').click();
  await button(page, 'Check mark').click();
  await button(page, 'Done').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  return onDisk(phoneOf(page).saved[0].bytes);
}

/** Opens the file in a new run of the app and hands it on. */
async function again(browser: Browser, file: string) {
  const page = await browser.newPage({
    baseURL: 'http://127.0.0.1:4183',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await start(page, 'en', 1, { waiting: [{ name: 'doc.pdf', bytes: readFileSync(file) }] });
  await drawn(page);
  await button(page, 'Share').click();
  await expect.poll(() => phoneOf(page).shared.length).toBe(1);
  const out = onDisk(phoneOf(page).shared[0].bytes);
  await page.close();
  return out;
}

/** The words of the pages on which the green of the check mark is to be seen. */
function pagesWithMark(file: string) {
  const count = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' }))![1]);
  const found: string[] = [];
  for (let n = 1; n <= count; n++) {
    const only = ['-f', String(n), '-l', String(n)];
    execFileSync('pdftoppm', ['-r', '36', ...only, '-singlefile', file, file]);
    const ppm = readFileSync(`${file}.ppm`);
    const head = /^P6\s+\d+\s+\d+\s+255\s/.exec(ppm.subarray(0, 32).toString('latin1'))!;
    for (let i = head[0].length; i < ppm.length; i += 3) {
      if (ppm[i + 1] > ppm[i] + 50 && ppm[i + 1] > ppm[i + 2] + 20) {
        found.push(execFileSync('pdftotext', [...only, file, '-'], { encoding: 'utf8' }).trim());
        break;
      }
    }
  }
  return found;
}

for (const [what, pages] of [
  ['removed the first page', '2-z'],
  ['put the pages in another order', '3,1,2'],
] as const) {
  test(`another program ${what}: the mark stays on its page`, async ({ page, browser }) => {
    const file = await ours(page);
    execFileSync('qpdf', [file, '--pages', '.', pages, '--', `${file}.changed`]);
    expect(pagesWithMark(`${file}.changed`)).toEqual(['Leaf 2']);
    expect(pagesWithMark(await again(browser, `${file}.changed`))).toEqual(['Leaf 2']);
  });
}

test('two files saved here and merged by another program: every mark stays', async ({ page, browser }) => {
  const first = await ours(page);
  const other = await browser.newPage({
    baseURL: 'http://127.0.0.1:4183',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const second = await ours(other);
  await other.close();
  execFileSync('qpdf', [first, '--pages', first, second, '--', `${first}.merged`]);
  expect(pagesWithMark(`${first}.merged`)).toHaveLength(2);
  expect(pagesWithMark(await again(browser, `${first}.merged`))).toHaveLength(2);
});
