// Temporary: what does the published version really do on Windows?
/* global document, window -- used inside page.evaluate(), which runs in the app window */
import { spawn, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  writeFileSync,
  copyFileSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { RELEASES } from '../published-release.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const PROGRAM = join(homedir(), 'AppData', 'Local', 'Namat Studio', 'namat-studio.exe');
const POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
const shots = resolve('shots');
mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'namat-'));
const ps = (c) => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', c], {
    encoding: 'utf8',
  });
  if (r.status) console.log('PS', r.stderr);
  return r.stdout.trim();
};

const hands = spawn(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'windows-hands.ps1')],
  { stdio: ['pipe', 'pipe', 'inherit'] }
);
const waiting = [];
createInterface({ input: hands.stdout }).on('line', (l) => {
  const a = JSON.parse(l);
  const w = waiting.shift();
  a.ok ? w.ok(a.value) : w.no(new Error(a.error));
});
const ask = (command) =>
  new Promise((ok, no) => {
    waiting.push({ ok, no });
    hands.stdin.write(JSON.stringify(command) + '\n');
  });

const VK = {
  Control: 0x11,
  Shift: 0x10,
  Alt: 0x12,
  F5: 0x74,
  F11: 0x7a,
  F3: 0x72,
  F7: 0x76,
  F12: 0x7b,
  Escape: 0x1b,
  Enter: 0x0d,
  Tab: 9,
};
async function press(combo) {
  const keys = combo.split('+').map((k) => VK[k] ?? k.toUpperCase().charCodeAt(0));
  for (const key of keys) await ask({ do: 'keydown', key });
  for (const key of keys.reverse()) await ask({ do: 'keyup', key });
  await sleep(1200);
}
let n = 0;
const picture = async (name) =>
  ask({ do: 'picture', file: join(shots, `${String(++n).padStart(2, '0')}-${name}.png`) });
const windows = async () =>
  (await ask({ do: 'windows' }))
    .filter((w) => w.title || !/Shell|Progman|Worker/.test(w.kind))
    .map((w) => `${w.kind}«${w.title}»${w.width}x${w.height}`);

async function step(name, body) {
  try {
    console.log(`\n== ${name}`);
    await body();
  } catch (e) {
    console.log('   FAILED', e.message);
  }
}

const version = process.argv[2];
const installer = join(work, 'setup.exe');
writeFileSync(
  installer,
  Buffer.from(
    await (
      await fetch(`${RELEASES}/download/v${version}/Namat.Studio_${version}_x64-setup.exe`)
    ).arrayBuffer()
  )
);
spawnSync(installer, ['/S'], { stdio: 'inherit' });
console.log('installed', existsSync(PROGRAM));
ps(
  `New-Item -Path '${POLICY}' -Force | Out-Null; Set-ItemProperty -Path '${POLICY}' -Name 'namat-studio.exe' -Value '--remote-debugging-port=9333'`
);
const file = join(work, 'multi.pdf');
copyFileSync(join(here, '../../tests/fixtures/multi-page.pdf'), file);
const second = join(work, 'dropped.pdf');
copyFileSync(join(here, '../../tests/fixtures/rotated-pages.pdf'), second);

let browser, page;
async function open(files) {
  spawn(PROGRAM, files, { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) {
    try {
      browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { timeout: 5000 });
      break;
    } catch {
      await sleep(1000);
    }
  }
  for (let i = 0; i < 30 && !page; i++) {
    page = browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((p) => p.url().includes('tauri.localhost'));
    await sleep(500);
  }
  await page.getByTestId('app-menu-bar').waitFor();
  await sleep(4000);
}
const mainWindow = async () => (await ask({ do: 'windows' })).find((w) => /Namat Studio — /.test(w.title));
async function origin() {
  const main = await mainWindow();
  const child = (await ask({ do: 'children', id: main.id })).find(
    (w) => w.kind === 'Chrome_RenderWidgetHostHWND'
  );
  return child ?? main;
}
async function clickAt(x, y, button = 'left') {
  const o = await origin();
  await ask({ do: 'move', x: Math.round(o.x + x), y: Math.round(o.y + y) });
  await ask({ do: 'down', button });
  await ask({ do: 'up', button });
  await sleep(900);
}
async function click(locator, button) {
  const b = await locator.boundingBox();
  await clickAt(b.x + b.width / 2, b.y + b.height / 2, button);
}

await open([file]);
console.log(await browser.version());
await ask({ do: 'front', id: (await mainWindow()).id });
await clickAt(500, 500);
await picture('start');
console.log('windows', await windows());

await step('Ctrl+R reloads?', async () => {
  await page.evaluate(() => {
    window.__mark = 1;
  });
  await press('Control+Shift+R');
  await sleep(2500);
  console.log('   survived Ctrl+Shift+R:', await page.evaluate(() => window.__mark === 1));
  await page.evaluate(() => {
    window.__mark = 1;
  });
  await press('Control+R');
  await sleep(2500);
  console.log('   survived Ctrl+R:', await page.evaluate(() => window.__mark === 1));
  await picture('after-ctrl-r');
});
await step('Ctrl+P', async () => {
  await press('Control+P');
  await sleep(4000);
  console.log(await windows());
  await picture('ctrl-p');
  await press('Escape');
  await sleep(1000);
});
for (const key of [
  'F3',
  'F7',
  'Control+J',
  'Control+G',
  'Control+U',
  'Control+Shift+I',
  'Control+N',
  'Control+H',
])
  await step(key, async () => {
    await press(key);
    console.log(
      '  ',
      await windows(),
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .map((p) => p.url())
    );
    await picture(key.replaceAll('+', '-'));
    await press('Escape');
  });
await step('right click', async () => {
  await clickAt(200, 15, 'right');
  await picture('right-click-menubar');
  await press('Escape');
  await clickAt(600, 600, 'right');
  await picture('right-click-page');
  await press('Escape');
});
await step('link', async () => {
  const l = page.locator('a[target=_blank]').first();
  console.log(await l.getAttribute('href'));
  await click(l);
  await sleep(5000);
  console.log(await windows());
  await picture('link');
  console.log(page.url());
});
await step('F11', async () => {
  await ask({ do: 'front', id: (await mainWindow()).id });
  await press('F11');
  const m = await mainWindow();
  console.log('   window', m.width, m.height, await page.evaluate(() => !!document.fullscreenElement));
  await picture('f11');
  await press('F11');
});
await step('PNG', async () => {
  await click(page.getByRole('button', { name: /^ملف$/ }));
  await click(page.getByText('حفظ الصفحة الحالية كصورة PNG'));
  await sleep(3000);
  console.log(await windows(), readdirSync(join(homedir(), 'Downloads')));
  await picture('png');
});
await step('drop', async () => {
  const o = await origin();
  spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(here, 'windows-dragged-file.ps1'),
      '-Files',
      second,
      '-X',
      String(o.x),
      '-Y',
      String(o.y + 300),
    ],
    { stdio: 'inherit' }
  );
  await sleep(4000);
  await picture('drop-source');
  await ask({ do: 'move', x: o.x + 70, y: o.y + 370 });
  await ask({ do: 'down', button: 'left' });
  for (let i = 1; i <= 12; i++) {
    await ask({ do: 'move', x: o.x + 70 + i * 40, y: o.y + 370 + i * 5 });
    await sleep(120);
  }
  await picture('drop-over');
  await ask({ do: 'up', button: 'left' });
  await sleep(3000);
  console.log('   tabs', await page.getByText('dropped.pdf').count(), await windows());
  await picture('dropped');
});
await step('open dialog', async () => {
  await ask({ do: 'front', id: (await mainWindow()).id });
  await press('Control+O');
  await sleep(2500);
  console.log(await windows());
  const alive = await Promise.race([page.evaluate(() => 'alive'), sleep(3000).then(() => 'no answer')]);
  console.log('   page', alive);
  await picture('open-dialog');
  await press('Escape');
  await sleep(1000);
});

// How can a PDF be printed from here?
const cdp = await page.context().newCDPSession(page);
await cdp.send('Page.setBypassCSP', { enabled: true });
await page.reload();
await page.getByTestId('app-menu-bar').waitFor();
await sleep(2000);
const data = readFileSync(file).toString('base64');
await step('print: iframe', async () => {
  console.log(
    await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const f = document.createElement('iframe');
      f.id = 'pf';
      f.style.cssText = 'position:fixed;left:0;top:0;width:600px;height:500px;z-index:9999;background:#fff';
      f.src = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      document.body.appendChild(f);
      await new Promise((r) => {
        f.onload = r;
        setTimeout(r, 8000);
      });
      await new Promise((r) => setTimeout(r, 2500));
      return 'loaded';
    }, data)
  );
  await picture('iframe-loaded');
  console.log(
    await page.evaluate(() => {
      try {
        setTimeout(() => document.getElementById('pf').contentWindow.print(), 0);
        return 'asked';
      } catch (e) {
        return String(e);
      }
    })
  );
  await sleep(6000);
  console.log(await windows());
  await picture('iframe-print');
  await press('Escape');
  await sleep(1500);
  await picture('iframe-print-escaped');
});
await step('print: pages as pictures', async () => {
  await page.evaluate(() => {
    document.getElementById('pf')?.remove();
    const s = document.createElement('style');
    s.textContent =
      '@page{size:400pt 300pt;margin:0}@media screen{#pc{display:none}}@media print{#root{display:none}#pc div{break-after:page;height:300pt;display:flex;align-items:center;justify-content:center;font-size:40pt}}';
    document.head.appendChild(s);
    const d = document.createElement('div');
    d.id = 'pc';
    d.innerHTML = '<div>ONE</div><div>TWO</div><div>THREE</div>';
    document.body.appendChild(d);
    document.body.style.overflow = 'visible';
    setTimeout(() => window.print(), 0);
  });
  await sleep(6000);
  const w = await windows();
  console.log(w);
  await picture('pictures-print');
  const all = await ask({ do: 'windows' });
  for (const one of all.filter((x) => /Chrome_WidgetWin|Tauri|Namat|print/i.test(x.kind + x.title))) {
    try {
      console.log(one.kind, one.title, (await ask({ do: 'names', id: one.id })).slice(0, 80));
    } catch (e) {
      console.log(one.kind, e.message);
    }
  }
  await press('Escape');
  await sleep(1000);
});
await step('close with changes', async () => {
  await page.reload();
  await sleep(3000);
  await page.getByText('إنشاء مستند PDF فارغ').first().click();
  await sleep(2500);
  await page.keyboard.press('Escape');
  await picture('before-close');
  const m = await mainWindow();
  await ask({ do: 'front', id: m.id });
  await ask({ do: 'move', x: m.x + m.width - 24, y: m.y + 14 });
  await sleep(300);
  await picture('close-hover');
  await ask({ do: 'down', button: 'left' });
  await ask({ do: 'up', button: 'left' });
  await sleep(4000);
  console.log(await windows());
  await picture('closed');
});
spawnSync('taskkill', ['/F', '/IM', 'namat-studio.exe']);
hands.stdin.end();
process.exit(0);
