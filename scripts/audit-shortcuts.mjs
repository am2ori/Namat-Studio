/**
 * Presses the common shortcuts in the built app (`npm run build` first) on an English and on an Arabic keyboard, with a
 * fake desktop shell, and prints who acted: the app, or nobody so that the browser engine does what it likes.
 *
 *   node scripts/audit-shortcuts.mjs
 *
 * `window.open` answers null here, as it does in the real desktop window: Tauri refuses new windows by default.
 */
/* global window, document */
import { chromium } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { preview } from 'vite';

const doc = await PDFDocument.create();
for (let i = 1; i <= 5; i++) doc.addPage([400, 500]).drawText(`Page ${i}`, { x: 50, y: 400 });
const pdf = Array.from(await doc.save());
const server = await preview({
  preview: { port: 4398, strictPort: true, host: '127.0.0.1' },
  logLevel: 'error',
});
const browser = await chromium.launch();
// name, key on an English layout, key on the Arabic (101) layout, code, virtual key code, shift
const KEYS = [
  ['Ctrl+O', 'o', 'خ', 'KeyO', 79],
  ['Ctrl+N', 'n', 'ى', 'KeyN', 78],
  ['Ctrl+S', 's', 'س', 'KeyS', 83],
  ['Ctrl+Shift+S', 'S', 'ٍ', 'KeyS', 83, 1],
  ['Ctrl+P', 'p', 'ح', 'KeyP', 80],
  ['Ctrl+F', 'f', 'ب', 'KeyF', 70],
  ['Ctrl+W', 'w', 'ص', 'KeyW', 87],
  ['Ctrl+Z', 'z', 'ئ', 'KeyZ', 90],
  ['Ctrl+Y', 'y', 'غ', 'KeyY', 89],
  ['Ctrl+R', 'r', 'ق', 'KeyR', 82],
  ['F5', 'F5', 'F5', 'F5', 116, 0, 1],
  ['Ctrl+Tab', 'Tab', 'Tab', 'Tab', 9],
  ['Ctrl+0', '0', '0', 'Digit0', 48],
  ['Ctrl+=', '=', '=', 'Equal', 187],
  ['Ctrl+A', 'a', 'ش', 'KeyA', 65],
  ['Ctrl+G', 'g', 'ل', 'KeyG', 71],
  ['Ctrl+D', 'd', 'ي', 'KeyD', 68],
  ['Ctrl+Q', 'q', 'ض', 'KeyQ', 81],
  ['F1', 'F1', 'F1', 'F1', 112, 0, 1],
];
async function probe(place, layout, spec) {
  const [name, en, ar, code, vk, shift = 0, plain = 0] = spec;
  const context = await browser.newContext({ viewport: { width: 1300, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(
    ({ pdf, withDoc }) => {
      localStorage.setItem('namat_auto_update_check', '0');
      window.__did = [];
      let first = withDoc;
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd) => {
          if (cmd === 'drain_pending_files') {
            if (!first) return [];
            first = false;
            return [{ name: 'x.pdf', fullPath: 'C:/x.pdf' }];
          }
          if (cmd === 'read_opened_file') return new Uint8Array(pdf).buffer;
          window.__did.push(cmd);
          if (cmd === 'print_pdf') return 'pages'; // as on Windows
          return cmd === 'open_pdf_files' ? [] : cmd === 'updater_enabled' ? false : null;
        },
      };
      window.print = () => window.__did.push('window.print = prints the app screen');
      window.open = (u) => {
        window.__did.push('window.open ' + String(u).slice(0, 5));
        return null;
      };
    },
    { pdf, withDoc: place !== 'home' }
  );
  await page.goto('http://localhost:4398/');
  if (place !== 'home') {
    await page.locator('canvas').first().waitFor({ timeout: 15000 });
    if (place === 'home+tab') {
      await page.locator('button[title*=" v2."]').first().click();
      await page.getByText('فتح ملف PDF من جهازك').first().waitFor({ timeout: 5000 });
    }
  }
  await page.waitForTimeout(400);
  const state = () =>
    page.evaluate(() => ({
      tabs: document.querySelectorAll('[role=tab]').length,
      inputs: document.querySelectorAll('input').length,
      home: document.body.innerText.includes('فتح ملف PDF من جهازك'),
      text: document.body.innerText.length,
      canvasW: document.querySelector('canvas')?.clientWidth ?? 0,
    }));
  await page.evaluate(() => {
    window.__did = [];
    window.addEventListener('keydown', (e) => {
      if (['Control', 'Shift'].includes(e.key)) return;
      window.__seen = { key: e.key, handled: e.defaultPrevented };
      e.preventDefault();
    });
  });
  const before = await state();
  const cdp = await context.newCDPSession(page);
  const event = {
    key: layout === 'en' ? en : ar,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers: (plain ? 0 : 2) + (shift ? 8 : 0),
  };
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await page.waitForTimeout(700);
  const [did, seen, after] = [
    await page.evaluate(() => window.__did),
    await page.evaluate(() => window.__seen),
    await state(),
  ];
  const changed = Object.keys(before)
    .filter((k) => before[k] !== after[k])
    .map((k) => `${k} ${before[k]}->${after[k]}`);
  await context.close();
  return `${place.padEnd(8)} ${layout} ${name.padEnd(13)} ${seen?.handled ? 'app' : 'LEFT TO BROWSER'} | ${did.join(', ') || '-'} | ${changed.join(', ') || '-'}`;
}
const jobs = [];
for (const place of ['home', 'home+tab', 'document'])
  for (const layout of ['en', 'ar'])
    for (const k of KEYS) if (layout === 'en' || k[1] !== k[2]) jobs.push([place, layout, k]);
const out = new Array(jobs.length);
let next = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await probe(...jobs[i]).catch(
        (e) => `${jobs[i][0]} ${jobs[i][1]} ${jobs[i][2][0]} ERROR ${e.message.split('\n')[0]}`
      );
    }
  })
);
console.log(out.join('\n'));
await browser.close();
await server.close();
process.exit();
