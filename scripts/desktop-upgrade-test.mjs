#!/usr/bin/env node
/**
 * Upgrades a real Windows installation and checks what the user then sees.
 *
 *   node scripts/desktop-upgrade-test.mjs --wipe-this-machine --from latest --to new-setup.exe
 *     [--by-button] [--normal-user] [--expect-fault old|empty] [--shots <folder>]
 *
 * `--from` / `--to` take the path of an installer, a published version (2.2.1) or `latest`. `--from 2.2.1,2.2.2` is a
 * computer that went through both: up to 2.2.2 its window still shows 2.2.1. `--shots` saves a picture of
 * the window at every stage.
 * `--by-button` updates with the button inside the app, from the real update server, so `--to` must be what that server
 * offers (`latest`).
 * `--normal-user` starts the app without administrator rights, which CI machines have and people do not.
 *
 * Installs the old version, uses it (opens a PDF, starts it once more), installs the new one over it the way the in-app
 * updater does, and starts it by "double-clicking" another PDF. It passes only when:
 *   - the interface on screen is the one embedded in the installed program file (not a cached older one),
 *     and shows the program's own version;
 *   - the second PDF is open, and both files are in Recent files after one more start;
 *   - no service worker and no worker cache are left.
 * `--expect-fault` is the control: it passes only when the new interface is NOT on screen, which proves that this test
 * sees the fault. 2.2.1 -> 2.2.2 has it. The old service worker asked the network for the page, at http://tauri.localhost,
 * which is port 80 of the computer itself:
 *   - `old`: nothing answers there, as on nearly every computer, and the worker shows the interface it kept;
 *   - `empty`: a web server answers there (CI machines run IIS), and the window stays empty.
 * tests/e2e/desktop-stale-interface.spec.ts has both.
 *
 * It installs and changes the real app and deletes its data, so it is meant for throwaway CI machines and refuses to
 * start without `--wipe-this-machine`.
 */
/* global document, caches -- used inside page.evaluate(), which runs in the app window */
import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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

const versionOf = (file) => powershell(`(Get-Item '${file}').VersionInfo.ProductVersion`);
const programVersion = () => versionOf(PROGRAM);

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

/** What the app itself says, such as a panic, and what Windows wrote down about crashes. */
const APP_LOG = join(mkdtempSync(join(tmpdir(), 'namat-log-')), 'app.log');
const crashes = () =>
  powershell(
    `Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2; StartTime = (Get-Date).AddMinutes(-10) } -MaxEvents 8 -ErrorAction SilentlyContinue | ForEach-Object { $_.ProviderName + ': ' + $_.Message } | Out-String -Width 600; exit 0`
  );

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
  if (NORMAL_USER) lowerLevel(PROGRAM);
  return programVersion();
}

const NORMAL_USER = process.argv.includes('--normal-user');

/** Windows starts a program with the lower of two levels: its caller's and the one on its file. */
function lowerLevel(program) {
  const run = spawnSync('icacls.exe', [program, '/setintegritylevel', 'medium'], { encoding: 'utf8' });
  if (run.status !== 0) fail(`icacls failed for ${program}: ${run.stdout}${run.stderr}`);
}

/**
 * Starts a program. For a normal user it takes both halves: runas ("basic user") removes the membership of the
 * administrators but keeps the high level, and the level on the file lowers that.
 */
function launch(program, args, name) {
  if (NORMAL_USER) {
    // runas wants the whole command as one argument, with \" inside it.
    const command = [program, ...args].map((part) => (/\s/.test(part) ? `\\"${part}\\"` : part)).join(' ');
    const run = spawnSync('runas.exe', ['/machine:amd64', '/trustlevel:0x20000', `"${command}"`], {
      windowsVerbatimArguments: true,
      encoding: 'utf8',
    });
    if (run.status !== 0) fail(`runas ended with ${run.status}: ${run.stdout}${run.stderr}`);
    return;
  }
  const log = openSync(APP_LOG, 'a');
  const child = spawn(program, args, { detached: true, stdio: ['ignore', log, log] });
  child.on('exit', (code) => console.log(`${name} ended with ${code}`));
  child.unref();
}

/** The rights the app gets: measured with a program started the same way, not assumed. */
async function rightsOfTheApp(work) {
  const probe = join(work, 'probe.exe');
  const report = join(work, 'groups.txt');
  const script = join(work, 'probe.cjs');
  copyFileSync(process.execPath, probe);
  if (NORMAL_USER) lowerLevel(probe);
  // "Elevated" is also a mark of its own, which stays on here although the rights are gone: see updateByButton().
  const mark = join(work, 'mark.ps1');
  writeFileSync(
    mark,
    `Add-Type -Namespace Win -Name Token -MemberDefinition '[DllImport("advapi32.dll")] public static extern bool GetTokenInformation(System.IntPtr token, int kind, out int value, int size, out int used);'
     $value = 0; $used = 0
     [void][Win.Token]::GetTokenInformation([Security.Principal.WindowsIdentity]::GetCurrent().Token, 20, [ref]$value, 4, [ref]$used)
     "mark=$value"`
  );
  // The full path, because Git brings another whoami.
  writeFileSync(
    script,
    `const run = (program, args) => require('child_process').spawnSync(program, args, { encoding: 'utf8' }).stdout;
     const groups = run('C:/Windows/System32/whoami.exe', ['/groups']);
     const mark = run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ${JSON.stringify(mark)}]);
     require('fs').writeFileSync(${JSON.stringify(report)}, groups + mark);`
  );
  launch(probe, [script], 'the probe');
  const groups = await until('the rights', 60, () => existsSync(report) && readFileSync(report, 'utf8'));
  const level = /S-1-16-(\d+)/.exec(groups) ?? fail('whoami shows no integrity level');
  const member = groups.split('\n').find((line) => line.includes('S-1-5-32-544')) ?? '';
  return {
    elevated: Number(level[1]) >= 12288, // 8192 is a normal program, 12288 an elevated one
    administrators: /deny only/i.test(member) ? 'deny only' : member ? 'member' : 'no',
    markedElevated: /mark=(\d)/.exec(groups)?.[1] === '1',
  };
}

/**
 * What the user does: waits for the offer and presses the button. The app does the rest and starts again.
 * Only the simulated normal user has to start it by hand. After an update the installer starts the app directly for a
 * program without the mark "elevated", and otherwise with the rights of the desktop. The simulated user still has that
 * mark but may not touch the desktop of the CI machine, so nothing starts. A real normal user has no such mark.
 */
async function updateByButton({ browser, page }, version, stage) {
  let banner = page.getByTestId('desktop-update-banner');
  // The app looks by itself once a day. After that people open About and press "ابحث عن تحديث".
  await until('the offer', 20, () => banner.isVisible()).catch(async () => {
    const about = page.getByRole('button', { name: 'حول البرنامج' });
    const brand = page.getByTestId('app-menu-bar').locator('button[title*=" v"]'); // opened About up to 2.2.1
    await ((await about.count()) ? about : brand).first().click();
    await page.getByTestId('about-updates').getByRole('button', { name: 'ابحث عن تحديث' }).click();
    const update = page.getByTestId('about-updates').getByRole('button', { name: 'حدّث الآن' });
    await until(
      'the offer after asking for it',
      60,
      async () => (await update.count()) || banner.isVisible()
    );
    // After 2.2.3 About installs the update itself. Before, its button only led to the banner behind it.
    if (await update.count()) banner = page.getByTestId('about-updates');
    else await page.getByRole('button', { name: 'إغلاق' }).first().click();
  });
  const offer = (await banner.innerText()).replace(/\s+/g, ' ');
  console.log('the app offers:', offer);
  if (!offer.includes(version)) fail(`The app does not offer ${version}`);
  await shoot(page, `${stage}-offer`);
  await banner.getByRole('button', { name: 'حدّث الآن' }).click();
  await until('the new program file', 180, () => programVersion() === version);
  await browser.close().catch(() => {}); // the old app is gone
  // Without $PID it would find itself, because the words are in its own command line.
  const installers = `@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match ' /UPDATE' }).Count`;
  await until('the installer to end', 60, () => Number(powershell(installers)) === 0);
}

/**
 * Starts the app like a user does: nobody is attached while it starts, because a debugger can hold up a service worker
 * and change the very thing this test looks at. Only then it is photographed, and only then connected to.
 */
async function start(stage, files = [], { mayBeBroken = false, startsItself = false } = {}) {
  if (!startsItself) launch(PROGRAM, files, `${stage}: the app`);
  await until('the app window', 60, async () => {
    const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    return targets.some((target) => target.type === 'page' && target.url.includes('tauri.localhost'));
  });
  await sleep(8000); // time to start, and for a repair to reload the page
  shootDesktop(`${stage}-screen`);
  const browser = await until('the debug connection', 60, () =>
    chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`, { timeout: 5000 })
  );
  const page = await until('the app page', 30, () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((candidate) => candidate.url().includes('tauri.localhost'))
  );
  try {
    await until('the interface', mayBeBroken ? 10 : 30, () => page.getByTestId('app-menu-bar').isVisible());
  } catch (error) {
    await explain(page);
    if (!mayBeBroken) throw error;
  }
  await shoot(page, `${stage}-page`);
  return { browser, page };
}

/** The window has no interface: what did it load, and what does the page get when it asks again? */
async function explain(page) {
  const report = page.evaluate(async () => {
    const ask = (url) =>
      fetch(url, { cache: 'no-store' }).then(async (response) => {
        const text = await response.text();
        return {
          status: response.status,
          headers: [...response.headers],
          length: text.length,
          text: text.slice(0, 150),
        };
      }, String);
    return {
      url: document.URL,
      state: document.readyState,
      html: document.documentElement.outerHTML.slice(0, 1500),
      worker: navigator.serviceWorker?.controller?.state,
      caches: await caches.keys(),
      requests: performance
        .getEntriesByType('resource')
        .map((entry) => `${entry.responseStatus} ${entry.transferSize} ${entry.name}`),
      // The worker asks outside for both before it looks in its cache: this is what it gets from there.
      again: { version: await ask('/version.json'), uncached: await ask('/sw.js?uncached') },
    };
  });
  const answer = await Promise.race([report.catch(String), sleep(20_000, 'the page does not answer')]);
  console.dir(answer, { depth: 6 });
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
  return { ...shown, embedded: Boolean(shown.script) && readFileSync(PROGRAM).includes(shown.script) };
}

/** The whole screen, taken by Windows itself. */
function shootDesktop(name) {
  if (!process.argv.includes('--shots')) return;
  const file = join(shotsFolder(), `${name}.png`);
  const run = spawnSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; ` +
      `$area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; ` +
      `$image = New-Object System.Drawing.Bitmap $area.Width, $area.Height; ` +
      `[System.Drawing.Graphics]::FromImage($image).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size); ` +
      `$image.Save('${file}')`,
  ]);
  if (run.status !== 0) console.log(`no picture "${name}"`);
}

function shotsFolder() {
  const folder = resolve(option('--shots'));
  mkdirSync(folder, { recursive: true });
  return folder;
}

/** Pictures help to understand a result; a missing one never decides it. */
async function shoot(page, name) {
  if (!process.argv.includes('--shots')) return;
  await page
    .screenshot({ path: join(shotsFolder(), `${name}.png`), timeout: 15_000 })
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
  const expectFault = process.argv.includes('--expect-fault') && option('--expect-fault');
  if (expectFault && !['old', 'empty'].includes(expectFault)) fail('--expect-fault takes "old" or "empty"');
  const work = mkdtempSync(join(tmpdir(), 'namat-upgrade-'));
  const [from, ...later] = await Promise.all(
    option('--from')
      .split(',')
      .map((source) => installerFor(source, work))
  );
  const to = await installerFor(option('--to'), work);
  const target = versionOf(to);
  const byButton = process.argv.includes('--by-button');
  const first = join(work, 'before-update.pdf');
  const second = join(work, 'after-update.pdf');
  await samplePdf(first, 3);
  await samplePdf(second, 5);
  const rights = await rightsOfTheApp(work);
  console.log('rights of the app:', rights);
  if (NORMAL_USER && (rights.elevated || rights.administrators === 'member'))
    fail('The app is no normal user');
  const newProfile = () => APP_DATA.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  newProfile();
  armed = true;
  openDebugPort();

  let oldVersion = install(from);
  let app = await start(`1-installed-${oldVersion}`, [first]);
  const { Browser: webView } = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json();
  const how = [
    webView,
    rights.elevated ? 'administrator' : 'normal user',
    byButton ? 'button in the app' : 'installer',
  ];
  console.log('this run:', how.join(', '));
  await opened(app.page, 3);
  const before = await look(app.page);
  console.log(`old program ${oldVersion}:`, before);
  if (!before.embedded) fail('The old version does not show its own interface on a clean machine');
  await sleep(4000); // the old worker fills its cache, and the recent file is stored
  await stop(app);

  for (const installer of later) oldVersion = install(installer, ['/UPDATE']);

  // Nobody updates after a single start. Up to 2.2.2 this start already goes through the old worker, so it may be broken.
  app = await start(`2-second-start-${oldVersion}`, [], { mayBeBroken: true });
  const secondStart = await look(app.page);
  console.log(`second start of ${oldVersion}:`, secondStart);

  if (byButton) {
    if (!secondStart.version) {
      console.log('the window is empty, so there is no button to press: starting over with a new profile');
      await stop(app);
      newProfile();
      app = await start(`2-new-profile-${oldVersion}`, [first]);
      await opened(app.page, 3);
    }
    await updateByButton(app, target, `2-${oldVersion}`);
    if (NORMAL_USER) lowerLevel(PROGRAM); // the installer wrote a new file
    app = await start(`3-by-button-${oldVersion}-to-${target}`, [], {
      startsItself: !NORMAL_USER,
      mayBeBroken: Boolean(expectFault),
    });
    const restarted = await look(app.page);
    console.log(
      `program ${programVersion()} after the button${NORMAL_USER ? '' : ', started by itself'}:`,
      restarted
    );
    if (!expectFault && (!restarted.embedded || restarted.version !== target)) {
      fail(`After the button the window shows ${restarted.version ?? 'nothing'}, not ${target}`);
    }
    await stop(app);
  } else {
    await stop(app);
    install(to, ['/UPDATE']);
  }
  const newVersion = programVersion();
  app = await start(`3-updated-${oldVersion}-to-${newVersion}`, [second], {
    mayBeBroken: Boolean(expectFault),
  });
  const after = await look(app.page);
  console.log(`updated program ${newVersion}:`, after);

  if (expectFault) {
    await stop(app);
    const seen = after.embedded
      ? 'the new interface'
      : after.version === oldVersion
        ? 'old'
        : (after.version ?? 'empty');
    if (seen !== expectFault)
      fail(`Control failed: "${expectFault}" was expected in ${newVersion}, not ${seen}`);
    console.log(
      `CONTROL OK (${how}): program ${newVersion} shows ` +
        (seen === 'old' ? `the old interface ${after.version}` : 'an empty window')
    );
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

  app = await start(`4-next-start-${oldVersion}-to-${newVersion}`);
  const again = await look(app.page);
  console.log('next start:', again);
  if (!again.embedded || again.version !== newVersion || again.workers || again.caches.length) {
    fail(`The next start is not clean: ${JSON.stringify(again)}`);
  }
  for (const name of ['before-update.pdf', 'after-update.pdf']) {
    await until(`${name} in Recent files`, 30, () => app.page.getByText(name).first().isVisible());
  }
  await stop(app);
  console.log(`UPGRADE OK (${how}): ${oldVersion} -> ${newVersion}, recent files kept`);
}

let armed = false;
try {
  await main();
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  if (existsSync(APP_LOG)) console.error(`the app wrote:\n${readFileSync(APP_LOG, 'utf8')}`);
  if (process.platform === 'win32') {
    shootDesktop('failed-screen');
    console.error(`running:\n${processes()}`);
    console.error(`errors in the Windows log:\n${crashes()}`);
  }
  process.exitCode = 1;
} finally {
  if (armed) closeDebugPort();
}
process.exit();
