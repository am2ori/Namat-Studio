// What the tests of this folder share: a page with Arabic made here, and tools that are not ours to judge a saved file.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from '@playwright/test';

export function onDisk(bytes: Buffer, name = 'file.pdf') {
  const file = join(mkdtempSync(join(tmpdir(), 'namat-try-')), name);
  writeFileSync(file, bytes);
  return file;
}

/** What `pdftotext` reads, without the marks of direction. */
export const textOf = (bytes: Buffer, ...options: string[]) =>
  execFileSync('pdftotext', [...options, onDisk(bytes), '-'], { encoding: 'utf8' }).replace(
    /[\u200e\u200f\u202a-\u202e]/g,
    ''
  );

/** One A4 page with the given HTML, set by the browser, so Arabic is joined as in documents of real programs. */
export async function pageOf(browser: Browser, body: string) {
  const font = (subset: string) =>
    `@font-face{font-family:T;src:url(data:font/woff2;base64,${readFileSync(
      `node_modules/@fontsource/tajawal/files/tajawal-${subset}-400-normal.woff2`
    ).toString('base64')})}`;
  const page = await browser.newPage();
  await page.setContent(
    `<html dir="rtl" lang="ar"><meta charset="utf-8"><style>${font('arabic')}${font('latin')}` +
      `body{font-family:T;margin:40px;font-size:20px}</style><body>${body}</body>`
  );
  await page.evaluate(() => document.fonts.ready);
  const bytes = await page.pdf({ format: 'A4', printBackground: true });
  await page.close();
  return bytes;
}
