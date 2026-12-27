#!/usr/bin/env node
/**
 * Upgrades a real Windows installation and checks what the user then sees.
 *
 *   node scripts/desktop-upgrade-test.mjs --wipe-this-machine --from latest --to new-setup.exe
 *     [--expect-stale] [--shots <folder>]
 *
 * `--from` / `--to` take the path of an installer, a published version (2.2.1) or `latest`. `--shots` saves a picture of
 * the window at every stage.
 *
 * Installs the old version, uses it (opens a PDF), installs the new one over it the way the in-app updater does,
 * and starts it by "double-clicking" another PDF. It passes only when:
 *   - the interface on screen is the one embedded in the installed program file (not a cached older one),
 *     and shows the program's own version;
 *   - the second PDF is open, and both files are in Recent files after one more start;
 *   - no service worker and no worker cache are left.
 * `--expect-stale` is the control: it passes only when the old interface is still on screen, which proves that this
 * test sees the fault (2.2.1 -> 2.2.2 has it).
 *
 * It installs and changes the real app and deletes its data, so it is meant for throwaway CI machines and refuses to
 * start without `--wipe-this-machine`.
 */
/* global document, caches -- used inside page.evaluate(), which runs in the app window */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

const RELEASES = 'https://github.com/am2ori/Namat-Studio/releases';
const DEBUG_PORT = 9333;
const LOCAL = join(homedir(), 'AppData', 'Local');
const PROGRAM = join(LOCAL, 'Namat Studio', 'namat-studio.exe');
// CI runs as administrator, and for such a process WebView2 ignores the WEBVIEW2_* environment variables: only a machine
// policy can open the debug port (Microsoft Edge docs, "Develop secure WebView2 apps"). Removed again at the end.
const DEBUG_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments';
const APP_DATA = [join(LOCAL, 'studio.namat.pdf'), join(homedir(), 'AppData', 'Roaming', 'studio.namat.pdf')];

function fail(message) {
  throw new Error(message);
}

function powershell(command) {
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
  });
  if (run.status !== 0) fail(`PowerShell failed: ${run.stderr}`);
  return run.stdout.trim();
}

const programVersion = () => powershell(`(Get-Item '${PROGRAM}').VersionInfo.ProductVersion`);

/** Processes of the app itself and of the web view that belongs to it. */
const runningCount = () =>
  Number(
    powershell(
      `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'namat-studio.exe' -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -match 'studio\\.namat\\.pdf') }).Count`
    )
  );

function openDebugPort() {
  powershell(
    `if (-not (Test-Path '${DEBUG_POLICY}')) { New-Item -Path '${DEBUG_POLICY}' -Force | Out-Null }; ` +
      `Set-ItemProperty -Path '${DEBUG_POLICY}' -Name 'namat-studio.exe' -Value '--remote-debugging-port=${DEBUG_PORT}'`
  );
}

function closeDebugPort() {
  powershell(
    `Remove-ItemProperty -Path '${DEBUG_POLICY}' -Name 'namat-studio.exe' -ErrorAction SilentlyContinue; exit 0`
  );
}

/** For a failure: is the app running, and with which web view arguments? */
const processes = () =>
  powershell(
    `Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'namat-studio.exe', 'msedgewebview2.exe' } | ForEach-Object { $_.Name + ' ' + $_.CommandLine } | Out-String -Width 1500`
  );

async function until(what, seconds, probe) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(500);
  }
  return fail(`Timed out after ${seconds}s waiting for ${what}${last ? ` (${last.message})` : ''}`);
}

/** A local installer as it is; a published version is downloaded from its (public) release. */
async function installerFor(source, work) {
  if (existsSync(source)) return resolve(source);
  let version = source;
  if (source === 'latest') {
    const feed = await fetch(`${RELEASES}/latest/download/latest.json`); // the file the in-app updater reads
    if (!feed.ok) fail(`latest.json answered ${feed.status}`);
    version = (await feed.json()).version;
  }
  if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`"${source}" is neither a file, a version nor "latest"`);
  const res = await fetch(`${RELEASES}/download/v${version}/Namat.Studio_${version}_x64-setup.exe`);
  if (!res.ok) fail(`The installer of ${version} answered ${res.status}`);
  const file = join(work, `namat-${version}-setup.exe`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

function install(installer, extra = []) {
  const run = spawnSync(installer, ['/S', ...extra], { stdio: 'inherit', timeout: 180_000 });
  if (run.status !== 0) fail(`${installer} ended with ${run.status ?? run.error?.message}`);
  if (!existsSync(PROGRAM)) fail(`${PROGRAM} is missing after installing ${installer}`);
  return programVersion();
}

async function start(files = []) {
  spawn(PROGRAM, files, { detached: true, stdio: 'ignore' }).unref();
  const browser = await until('the app window', 60, () =>
    chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`, { timeout: 5000 })
  );
  const page = await until('the app page', 30, () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes('tauri.localhost'))
  );
  const interfaceIsUp = () => until('the interface', 60, () => page.getByTestId('app-menu-bar').isVisible());
  await interfaceIsUp();
  await sleep(3000); // a repair reloads the page once: look at what stays
  await interfaceIsUp();
  return { browser, page };
}

async function stop({ browser }) {
  await browser.close().catch(() => {}); // only disconnects
  spawnSync('taskkill', ['/IM', 'namat-studio.exe'], { stdio: 'ignore' }); // asks the window to close, like the X
  await until('the app to close', 60, () => runningCount() === 0);
}

/** What is on the screen, and whether it is the interface this program file contains. */
async function look(page) {
  const shown = await page.evaluate(async () => ({
    version: /v(\d+\.\d+\.\d+)/.exec(
      document.querySelector('[data-testid="app-menu-bar"]')?.textContent ?? ''
    )?.[1],
    script: [...document.scripts].map((s) => /\/assets\/index-[\w-]+\.js/.exec(s.src)?.[0]).find(Boolean),
    controlled: Boolean(navigator.serviceWorker?.controller),
    workers: (await navigator.serviceWorker?.getRegistrations())?.length ?? 0,
    caches: await caches.keys(),
  }));
  if (!shown.script) fail('The page has no main script to compare');
  return { ...shown, embedded: readFileSync(PROGRAM).includes(shown.script) };
}

/** Pictures help to understand a result; a missing one never decides it. */
async function shoot(page, name) {
  if (!process.argv.includes('--shots')) return;
  const folder = resolve(option('--shots'));
  mkdirSync(folder, { recursive: true });
  await page
    .screenshot({ path: join(folder, `${name}.png`), timeout: 15_000 })
    .catch((error) => console.log(`no picture "${name}": ${error.message.split('\n')[0]}`));
}

async function samplePdf(path, pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([400, 300]);
  writeFileSync(path, await doc.save());
}

const opened = (page, pages) =>
  until(`a ${pages}-page file to open`, 60, () => page.getByText(`1 / ${pages}`).first().isVisible());

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? fail(`${name} is required`) : process.argv[at + 1];
}

async function main() {
  if (process.platform !== 'win32' || !process.argv.includes('--wipe-this-machine')) {
    fail('This replaces the installed app and deletes its data: only for a throwaway Windows machine.');
  }
  const expectStale = process.argv.includes('--expect-stale');
  const work = mkdtempSync(join(tmpdir(), 'namat-upgrade-'));
  const from = await installerFor(option('--from'), work);
  const to = await installerFor(option('--to'), work);
  const first = join(work, 'before-update.pdf');
  const second = join(work, 'after-update.pdf');
  await samplePdf(first, 3);
  await samplePdf(second, 5);
  for (const dir of APP_DATA) rmSync(dir, { recursive: true, force: true });
  armed = true;
  openDebugPort();

  const oldVersion = install(from);
  let app = await start([first]);
  await opened(app.page, 3);
  await shoot(app.page, `1-installed-${oldVersion}`);
  const before = await look(app.page);
  console.log(`old program ${oldVersion}:`, before);
  if (!before.embedded) fail('The old version does not show its own interface on a clean machine');
  await sleep(4000); // the old worker fills its cache, and the recent file is stored
  await stop(app);

  const newVersion = install(to, ['/UPDATE']);
  app = await start([second]);
  const after = await look(app.page);
  console.log(`updated program ${newVersion}:`, after);
  await shoot(app.page, `2-updated-${oldVersion}-to-${newVersion}`);

  if (expectStale) {
    const reach = await app.page.evaluate(async () => {
      const read = (url) =>
        fetch(url, { cache: 'no-store' }).then(
          async (r) => `${r.status} ${(await r.text()).slice(0, 80)}`,
          String
        );
      return { versionJson: await read('/version.json'), notCached: await read('/sw.js?direct') };
    });
    console.log('what the page can read through the old worker:', reach);
    await stop(app);
    if (after.embedded) fail('Control failed: the old interface was expected to stay on screen');
    console.log(`CONTROL OK: program ${newVersion} still shows the interface of ${after.version}`);
    return;
  }

  if (!after.embedded || after.version !== newVersion) {
    fail(`The program is ${newVersion} but the window shows ${after.version} (${after.script})`);
  }
  await opened(app.page, 5);
  const clean = await look(app.page);
  if (clean.controlled || clean.workers || clean.caches.length) {
    fail(`A service worker or its cache is left: ${JSON.stringify(clean)}`);
  }
  await sleep(4000);
  await stop(app);

  app = await start();
  const again = await look(app.page);
  console.log('next start:', again);
  await shoot(app.page, `3-next-start-${oldVersion}-to-${newVersion}`);
  if (!again.embedded || again.version !== newVersion || again.workers || again.caches.length) {
    fail(`The next start is not clean: ${JSON.stringify(again)}`);
  }
  for (const name of ['before-update.pdf', 'after-update.pdf']) {
    await until(`${name} in Recent files`, 30, () => app.page.getByText(name).first().isVisible());
  }
  await stop(app);
  console.log(`UPGRADE OK: ${oldVersion} -> ${newVersion}, recent files kept`);
}

let armed = false;
try {
  await main();
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  if (armed) console.error(processes());
  process.exitCode = 1;
} finally {
  if (armed) closeDebugPort();
}
process.exit();
