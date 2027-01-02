/**
 * The installed app on a Windows desktop, for scripts/desktop-functions-test.mjs: the real program, with a real mouse and
 * keyboard (windows-hands.ps1), and its page read through the debug port of WebView2. Needs administrator rights: only a
 * machine policy opens that port for a program (see scripts/desktop-upgrade-test.mjs).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { until } from './until.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEBUG_PORT = 9333;
const DEBUG_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
const DATA = ['Local', 'Roaming'].map((kind) => join(homedir(), 'AppData', kind, 'studio.namat.pdf'));
const NAMED_KEYS = {
  Control: 0x11,
  Shift: 0x10,
  Alt: 0x12,
  Escape: 0x1b,
  Enter: 0x0d,
  Tab: 0x09,
  Backspace: 0x08,
  Delete: 0x2e,
  Left: 0x25,
  Right: 0x27,
  Equal: 0xbb,
  Minus: 0xbd,
};
/** The key at this place of the keyboard. Windows gives letter keys the same number on an Arabic layout. */
function keyNumber(name) {
  const number =
    NAMED_KEYS[name] ??
    (/^F\d+$/.test(name) ? 0x6f + Number(name.slice(1)) : undefined) ??
    /^(?:Key|Digit)(\w)$/.exec(name)?.[1].charCodeAt(0);
  if (!number) throw new Error(`no such key: ${name}`);
  return number;
}

function powershell(command) {
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
  });
  if (run.status !== 0) throw new Error(`PowerShell failed: ${run.stderr}`);
  return run.stdout.trim();
}
const script = (name) => ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(HERE, name)];

export async function windowsComputer({ program }) {
  const image = basename(program);
  powershell(
    `New-Item -Path '${DEBUG_POLICY}' -Force | Out-Null; ` +
      `Set-ItemProperty -Path '${DEBUG_POLICY}' -Name '${image}' -Value '--remote-debugging-port=${DEBUG_PORT}'`
  );

  // Both languages, as on a computer of a user who types both.
  powershell('Set-WinUserLanguageList en-US, ar-SA -Force');

  const hands = spawn('powershell.exe', script('windows-hands.ps1'), { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  createInterface({ input: hands.stdout }).on('line', (line) => {
    const { ok, value, error } = JSON.parse(line);
    const { resolve, reject } = waiting.shift();
    if (ok) resolve(value);
    else reject(new Error(error));
  });
  const ask = (command) =>
    new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      hands.stdin.write(`${JSON.stringify(command)}\n`);
    });

  let browser;
  let page;
  let before = new Set();
  const windows = async () =>
    (await ask({ do: 'windows' })).filter((w) => w.width > 20 && w.height > 20 && !/^tooltips/.test(w.kind));
  const main = async () => (await windows()).find((w) => w.title.startsWith('Namat Studio — '));
  const others = async () =>
    (await windows()).filter(
      (w) => !before.has(w.id) && !w.title.startsWith('Namat Studio — ') && w.title !== 'NamatDragSource'
    );
  const running = () =>
    /namat-studio/i.test(
      spawnSync('tasklist', ['/FI', `IMAGENAME eq ${image}`], { encoding: 'utf8' }).stdout
    );

  /** Where the page begins on the screen. */
  async function origin() {
    const { id } = await until('the window', 10, main);
    const [view] = (await ask({ do: 'children', id }))
      .filter((w) => w.kind === 'Chrome_RenderWidgetHostHWND')
      .sort((a, b) => b.width * b.height - a.width * a.height);
    if (!view) throw new Error('the window shows no page');
    return view;
  }
  async function move(x, y, { from } = {}) {
    const at = from ?? (await origin());
    await ask({ do: 'move', x: Math.round(at.x + x), y: Math.round(at.y + y) });
  }
  const press = async (combo) => {
    const keys = combo.split('+').map(keyNumber);
    for (const key of keys) await ask({ do: 'keydown', key });
    for (const key of keys.reverse()) await ask({ do: 'keyup', key });
    await sleep(350);
  };
  /** Changes the language as the user does, with the Windows key and Space. */
  const keyboard = async (language) => {
    const wanted = language === 'ar' ? 0x01 : 0x09; // whatever the country
    let answer;
    for (let i = 0; i < 6; i += 1) {
      answer = await ask({ do: 'language' });
      if ((answer & 0x3ff) === wanted) return;
      await ask({ do: 'keydown', key: 0x5b });
      await ask({ do: 'keydown', key: 0x20 });
      await ask({ do: 'keyup', key: 0x20 });
      await ask({ do: 'keyup', key: 0x5b });
      await sleep(1800); // the list of languages goes away again
    }
    throw new Error(`the keyboard stays at language 0x${answer.toString(16)}`);
  };

  const computer = {
    system: 'windows',
    async open(files = []) {
      page = undefined;
      before = new Set((await windows()).map((w) => w.id));
      spawn(program, files, { detached: true, stdio: 'ignore' }).unref();
      browser = await until('the debug port', 40, () =>
        chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`, { timeout: 3000 })
      );
      page = await until('the page of the app', 20, () =>
        browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((one) => one.url().includes('tauri.localhost'))
      ).catch(async (error) => {
        throw new Error(`${error.message}; ${await computer.webView()}`);
      });
      const { id } = await until('the window', 20, main);
      await ask({ do: 'front', id });
    },
    doubleClick: (file) => spawn(program, [file], { detached: true, stdio: 'ignore' }).unref(),
    page: (body, ...args) => page.evaluate(`(${body}).apply(null, ${JSON.stringify(args)})`),
    press,
    keyboard,
    async type(text) {
      await keyboard('en');
      await ask({ do: 'type', text });
      await sleep(400);
    },
    async click(x, y, { button = 'left' } = {}) {
      await move(x, y);
      await sleep(80);
      await ask({ do: 'down', button });
      await ask({ do: 'up', button });
      await sleep(350);
    },
    async select(from, to) {
      await move(from.x, from.y);
      await ask({ do: 'down', button: 'left' });
      for (let i = 1; i <= 5; i += 1) {
        await move(from.x + ((to.x - from.x) * i) / 5, from.y + ((to.y - from.y) * i) / 5);
        await sleep(60);
      }
      await ask({ do: 'up', button: 'left' });
      await sleep(300);
    },
    async wheel(x, y, steps, held) {
      await move(x, y);
      await ask({ do: 'keydown', key: keyNumber(held) });
      for (let i = 0; i < Math.abs(steps); i += 1) {
        await ask({ do: 'wheel', steps: Math.sign(steps) });
        await sleep(80);
      }
      await ask({ do: 'keyup', key: keyNumber(held) });
      await sleep(300);
    },
    /** Drags a file from a window that plays Explorer onto the app. The two stand side by side, as a user has them. */
    async drop(file, look = () => {}) {
      const { id } = await main();
      await ask({ do: 'place', id, x: 400, y: 0, width: 1000, height: 800 });
      const script = join(HERE, 'windows-dragged-file.ps1');
      const place = ['-X', '100', '-Y', '300'];
      const explorer = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Document', file, ...place],
        { stdio: 'inherit' }
      );
      const source = await until('the window to drag from', 20, async () =>
        (await windows()).find((w) => w.title === 'NamatDragSource')
      );
      let hit;
      await until('the window to drag from under the mouse', 10, async () => {
        await ask({ do: 'front', id: source.id });
        await sleep(500);
        hit = await ask({ do: 'at', x: source.x + 70, y: source.y + 70 });
        return hit.id === source.id;
      }).catch((error) => {
        throw new Error(`${error.message}; there is ${JSON.stringify(hit)}`);
      });
      await look('source');
      await move(70, 70, { from: source });
      await ask({ do: 'down', button: 'left' });
      for (let i = 1; i <= 12; i += 1) {
        await move(160 + i * 40, 400);
        await sleep(100);
      }
      await sleep(400);
      await look('over');
      await ask({ do: 'up', button: 'left' });
      await sleep(900);
      await look('dropped');
      explorer.kill();
    },
    /** The print dialog of WebView2 is a part of the window. */
    async printDialog() {
      const window = await main();
      return (await ask({ do: 'names', id: window.id })).some((name) => /^Text:Total: \d+ sheet/.test(name));
    },
    async print(path, look = () => {}) {
      await until('the print dialog', 30, computer.printDialog);
      await sleep(1500);
      const { id } = await main();
      const names = await ask({ do: 'names', id });
      console.log(
        `      ${names.filter((name) => /^Text:(Total|Microsoft Print|\d)|containing/.test(name)).join('; ')}`
      );
      await look('dialog');
      await ask({ do: 'press', id, name: '^Print$', type: 'Button' });
      await computer.chooseFile(path);
      await sleep(1500);
    },
    others,
    /** For the log, when the page does not come: what the web view has open, and its processes. */
    async webView() {
      const targets = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`, {
        signal: AbortSignal.timeout(3000),
      })
        .then((answer) => answer.json())
        .then(
          (list) => list.map(({ type, url }) => `${type} ${url || '(no address)'}`).join(', ') || 'nothing'
        )
        .catch((error) => `no answer (${error.message})`);
      const processes = powershell(
        `(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'namat|msedgewebview2|EdgeUpdate' } | ForEach-Object { ` +
          `$kind = if ($_.CommandLine -match '--type=(\\S+)') { $Matches[1] } else { 'main' }; ` +
          `"$($_.Name) $kind $([int]((Get-Date) - $_.CreationDate).TotalSeconds)s" }) -join ', '`
      );
      return `the web view has open: ${targets}; running: ${processes}`;
    },
    /** For the log, when a check fails. */
    describe: async () =>
      (await windows())
        .map((w) => `${w.kind} «${w.title}» ${w.width}x${w.height} at ${w.x},${w.y}`)
        .join('; '),
    title: async () => (await main())?.title,
    size: main,
    fileDialog: async () => (await others()).find((w) => w.kind === '#32770'),
    async chooseFile(path) {
      const { id } = await until('the file dialog', 20, computer.fileDialog);
      await ask({ do: 'front', id });
      await sleep(700); // the box for the name has the focus then
      await ask({ do: 'setclipboard', text: path });
      await press('Control+KeyA');
      await press('Control+KeyV');
      await sleep(300);
      await press('Enter');
      await until('the file dialog to close', 10, async () => !(await computer.fileDialog()));
    },
    async cancelDialog() {
      await press('Escape');
      await until(
        'the dialog to close',
        10,
        async () => !(await others()).length && !(await computer.printDialog())
      );
    },
    clipboard: () => ask({ do: 'clipboard' }),
    emptyClipboard: () => ask({ do: 'setclipboard', text: '-' }),
    /** The address some other program was started with, by now. */
    link: () =>
      powershell(
        `Get-CimInstance Win32_Process | Where-Object { $_.Name -notmatch 'powershell|webview' } | ` +
          `ForEach-Object { if ($_.CommandLine -match '(https?://[^\\s"]+)') { $Matches[1] } } | Select-Object -First 1`
      ) || null,
    async forgetLinks() {
      powershell(
        `Stop-Process -Name msedge, chrome, firefox, OpenWith -Force -ErrorAction SilentlyContinue; exit 0`
      );
      await sleep(500);
    },
    running,
    async closeButton() {
      const { x, y, width } = await main();
      await ask({ do: 'move', x: x + width - 24, y: Math.max(y, 0) + 14 });
      await sleep(200);
      await ask({ do: 'down', button: 'left' });
      await ask({ do: 'up', button: 'left' });
      await sleep(500);
    },
    picture: (file) => ask({ do: 'picture', file }),
    /** Ends the program as a power cut would. */
    async kill() {
      await browser?.close().catch(() => {}); // only lets go of the debug port
      spawnSync('taskkill', ['/F', '/T', '/IM', image]);
      await until('the program and its web view to end', 20, () =>
        powershell(
          `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq '${image}' -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -match 'studio\\.namat\\.pdf') }).Count -eq 0`
        ).includes('True')
      );
    },
    async forgetEverything() {
      for (const folder of DATA)
        await until(`${folder} to go`, 15, () => {
          rmSync(folder, { recursive: true, force: true });
          return !existsSync(folder);
        });
    },
    /** Keeps the file open, as another program does. */
    async protect(file) {
      await ask({ do: 'hold', file });
      return () => ask({ do: 'letgo' });
    },
    async finish() {
      hands.stdin.end();
      powershell(
        `Remove-ItemProperty -Path '${DEBUG_POLICY}' -Name '${image}' -ErrorAction SilentlyContinue; exit 0`
      );
    },
  };
  return computer;
}
