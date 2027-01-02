/** A form filled in 2.2.6, its pages then changed by another program: the answers stay. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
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

// form-of-2.2.6.pdf: made by the build of 2.2.6, two text fields answered ("shared-A", "own-A") and a signature. That
// version drew the answers on the page, under the empty boxes, and kept them in the attached data: other programs never
// showed them, so the app is where they are read.
for (const [what, args] of [
  // (With "--empty" qpdf leaves the attached data out, and with it the answers: nothing is left to read them from.)
  ['put a page in front', (file: string, blank: string) => [file, '--pages', blank, file]],
  [
    'added a file saved here behind it',
    (file: string, _: string, ours: string) => [file, '--pages', file, ours],
  ],
] as const) {
  test(`another program ${what}: the answers of a 2.2.6 form stay`, async ({ page, browser }) => {
    const other = await ours(page);
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const blank = onDisk(Buffer.from(await doc.save()), 'blank.pdf');
    const changed = `${other}.changed`;
    execFileSync('qpdf', [...args('tests/mobile/try/form-of-2.2.6.pdf', blank, other), '--', changed]);
    const again = await browser.newPage({
      baseURL: 'http://127.0.0.1:4183',
      viewport: { width: 800, height: 1400 },
      hasTouch: true,
      isMobile: true,
    });
    await start(again, 'en', 1, { waiting: [{ name: 'doc.pdf', bytes: readFileSync(changed) }] });
    await drawn(again);
    const boxes = again.locator('[data-testid="reading-area"] input[type=text]');
    await expect(boxes.first()).toHaveValue('shared-A');
    await expect(boxes.nth(1)).toHaveValue('own-A');
    await again.close();
  });
}
