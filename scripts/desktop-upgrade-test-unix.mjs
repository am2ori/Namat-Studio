#!/usr/bin/env node
/**
 * The macOS and Linux half of desktop-upgrade-test.mjs: is the new version on the screen after an update?
 *
 *   node scripts/desktop-upgrade-test-unix.mjs --wipe-this-machine --from latest --to <app, AppImage or version>
 *     [--shots <folder>]
 *
 * Starts the old version twice, puts the new one in its place the way the in-app updater does (it replaces the .app
 * folder or the AppImage file), and starts that twice. Nothing can be attached to the web view of these systems, so the
 * version is read from a picture of the screen (tesseract), which is also what the user sees.
 * What it needs around it (tesseract, and on Linux a display) comes from .github/actions/screen-reading.
 *
 * It replaces the real app and deletes its data, so it is meant for throwaway CI machines and refuses to start without
 * `--wipe-this-machine`.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const RELEASES = 'https://github.com/am2ori/Namat-Studio/releases';
const VERSION = /^\d+\.\d+\.\d+$/;
const MAC = process.platform === 'darwin';
const APP = MAC ? '/Applications/Namat Studio.app' : join(homedir(), 'Applications', 'Namat-Studio.AppImage');
const PROCESS = 'namat-studio';
const DATA = (
  MAC
    ? ['Library/WebKit', 'Library/Caches', 'Library/Application Support', 'Library/Saved Application State']
    : ['.local/share', '.cache', '.config']
).map((folder) => join(homedir(), folder));
const work = mkdtempSync(join(tmpdir(), 'namat-upgrade-'));
const APP_LOG = join(work, 'app.log');

function fail(message) {
  throw new Error(message);
}

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? fail(`${name} is required`) : process.argv[at + 1];
}

function run(program, args) {
  const result = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (result.status !== 0)
    fail(`${program} ended with ${result.status ?? result.error?.message}: ${result.stderr}`);
  return result.stdout;
}

/** Everything the app keeps, under its identifier or its program name. */
const dataFolders = () =>
  DATA.filter(existsSync).flatMap((folder) =>
    readdirSync(folder)
      .filter((name) => /^(studio\.namat\.pdf|namat-studio)/.test(name))
      .map((name) => join(folder, name))
  );

/** Files of a registered service worker in that data: none means that no worker can answer for the app. */
const workerFiles = () =>
  dataFolders().flatMap((folder) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(homedir().length + 1))
      .filter((file) => /service.?worker/i.test(file))
  );

/** A local build as it is; a published version is downloaded from its (public) release. */
async function appFor(source, name) {
  if (existsSync(source)) return resolve(source);
  let version = source;
  if (source === 'latest')
    version = (await (await fetch(`${RELEASES}/latest/download/latest.json`)).json()).version;
  if (!VERSION.test(version)) fail(`"${source}" is neither a file, a version nor "latest"`);
  const file = MAC ? 'Namat.Studio_universal.app.tar.gz' : `Namat.Studio_${version}_amd64.AppImage`;
  const res = await fetch(`${RELEASES}/download/v${version}/${file}`);
  if (!res.ok) fail(`${file} of ${version} answered ${res.status}`);
  const folder = join(work, name);
  mkdirSync(folder);
  const download = join(folder, file);
  writeFileSync(download, Buffer.from(await res.arrayBuffer()));
  if (!MAC) return download;
  run('tar', ['-xzf', download, '-C', folder]);
  return join(folder, 'Namat Studio.app');
}

function putInPlace(app) {
  rmSync(APP, { recursive: true, force: true });
  mkdirSync(resolve(APP, '..'), { recursive: true });
  // Links inside the .app stay as they are, otherwise its signature breaks.
  cpSync(app, APP, { recursive: true, verbatimSymlinks: true });
  if (!MAC) chmodSync(APP, 0o755);
}

const running = () => spawnSync('pgrep', ['-x', PROCESS]).status === 0;

async function until(what, seconds, probe) {
  for (let i = 0; i < seconds * 2; i += 1) {
    if (await probe()) return;
    await sleep(500);
  }
  fail(`Timed out after ${seconds}s waiting for ${what}`);
}

/** A picture of the whole screen, enlarged, because the version is written small. */
function photograph(stage) {
  const folder = process.argv.includes('--shots') ? resolve(option('--shots')) : work;
  mkdirSync(folder, { recursive: true });
  const picture = join(folder, `${stage}.png`);
  const large = join(work, `${stage}-large.png`);
  if (MAC) {
    run('screencapture', ['-x', picture]);
    const width = Number(/pixelWidth: (\d+)/.exec(run('sips', ['-g', 'pixelWidth', picture]))[1]);
    run('sips', ['--resampleWidth', String(width * 3), picture, '--out', large]);
  } else {
    run('import', ['-window', 'root', picture]);
    run('convert', [picture, '-resize', '300%', large]);
  }
  return large;
}

/** Every version number on the picture. The top bar, the start card and the status line show the app's own one. */
function versionsOn(picture) {
  const text = run('tesseract', [picture, '-', '--psm', '11']);
  return [...new Set([...text.matchAll(/(\d+\.\d+\.\d+)/g)].map((match) => match[1]))];
}

async function startAndLook(stage) {
  const log = openSync(APP_LOG, 'a');
  if (MAC) run('open', [APP]);
  else spawn(APP, [], { detached: true, stdio: ['ignore', log, log] }).unref();
  await until('the app to start', 60, running);
  await sleep(12_000); // the window, the interface, and for the old version its worker with a full cache
  if (!running()) fail(`${stage}: the app is not running any more`);
  const versions = versionsOn(photograph(stage));
  console.log(
    `${stage}: on the screen ${versions.join(', ') || 'no version'}; worker files ${workerFiles().length}`
  );
  spawnSync('pkill', ['-x', PROCESS]);
  await until('the app to close', 30, () => !running());
  return versions;
}

async function main() {
  if (process.platform === 'win32' || !process.argv.includes('--wipe-this-machine')) {
    fail(
      'This replaces the installed app and deletes its data: only for a throwaway macOS or Linux machine.'
    );
  }
  const from = await appFor(option('--from'), 'old');
  const to = await appFor(option('--to'), 'new');
  const target = VERSION.test(option('--to'))
    ? option('--to')
    : JSON.parse(readFileSync('package.json', 'utf8')).version;
  for (const folder of dataFolders()) rmSync(folder, { recursive: true, force: true });

  putInPlace(from);
  const [old] = await startAndLook('1-old-first-start');
  if (!old) fail('The old version shows no version number on a clean machine, so this test proves nothing');
  if (old === target) fail(`The old version is ${old} already`);
  await startAndLook('2-old-second-start');
  console.log('worker files of the old version:', workerFiles().slice(0, 10));

  putInPlace(to);
  for (const stage of ['3-new-first-start', '4-new-second-start']) {
    const versions = await startAndLook(`${stage}-${target}`);
    if (versions.length !== 1 || versions[0] !== target) {
      fail(`${stage}: the program is ${target} but the screen shows ${versions.join(', ') || 'no version'}`);
    }
  }
  console.log(`UPGRADE OK (${process.platform} ${process.arch}): ${old} -> ${target}`);
}

try {
  await main();
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  if (existsSync(APP_LOG)) console.error(`the app wrote:\n${readFileSync(APP_LOG, 'utf8')}`);
  console.error('data of the app:', dataFolders());
  process.exitCode = 1;
}
process.exit();
