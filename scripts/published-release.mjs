/**
 * Which published version an update test starts from, and its file. Used by desktop-upgrade-test.mjs and its -unix half.
 *
 * GitHub counts every download of a release, those of the tests too. So a file is fetched once and then kept in
 * `published-files/`, which CI carries from run to run (.github/actions/published-files):
 *
 *   node scripts/published-release.mjs versions latest       which versions these are, as a workflow output
 *   node scripts/published-release.mjs get 2.2.4 2.2.5       has their files for this system ready
 *   node scripts/published-release.mjs keep <folder> 2.2.5   puts the files of a new release aside, for every system
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RELEASES = 'https://github.com/am2ori/Namat-Studio/releases';
const RELEASES_API = 'https://api.github.com/repos/am2ori/Namat-Studio/releases';
const COPIES = 'published-files';

/** The file the tests install, by the name GitHub has for the system (`runner.os`). */
const FILES = {
  Windows: (version) => `Namat.Studio_${version}_x64-setup.exe`,
  macOS: () => 'Namat.Studio_universal.app.tar.gz',
  Linux: (version) => `Namat.Studio_${version}_amd64.AppImage`,
};
const SYSTEM = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[process.platform];

/** Versions of CHANGELOG.md below `version`, newest first. */
export function versionsBefore(version, changelog) {
  const parts = (text) => text.split('.').map(Number);
  const compare = (a, b) => parts(a).reduce((order, part, i) => order || part - parts(b)[i], 0);
  return [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\]/gm)]
    .map((match) => match[1])
    .filter((candidate) => compare(candidate, version) < 0)
    .sort((a, b) => compare(b, a));
}

/** The version the in-app updater offers now. */
export async function latestVersion() {
  const feed = await fetch(`${RELEASES}/latest/download/latest.json`);
  if (!feed.ok) throw new Error(`latest.json answered ${feed.status}`);
  return (await feed.json()).version;
}

/**
 * What people have who are going to get `target`: the latest version, or the one before it while `target` itself is the
 * latest (between two releases the version in package.json does not change).
 */
export async function versionToUpdate(target) {
  const latest = await latestVersion();
  if (latest !== target) return latest;
  for (const version of versionsBefore(target, readFileSync('CHANGELOG.md', 'utf8'))) {
    // Some versions of the changelog were never published.
    const feed = await fetch(`${RELEASES}/download/v${version}/latest.json`, { method: 'HEAD' });
    if (feed.ok) return version;
  }
  throw new Error(`No published version before ${target}`);
}

const copyOf = (version, system, copies) => join(copies, system, version, FILES[system](version));

/** The file of a published version: the copy at hand, or else a download, which is kept. */
export async function publishedFile(version, { system = SYSTEM, copies = COPIES } = {}) {
  const copy = copyOf(version, system, copies);
  if (!existsSync(copy)) {
    const file = FILES[system](version);
    const answer = await fetch(`${RELEASES}/download/v${version}/${file}`);
    if (!answer.ok) throw new Error(`${file} of ${version} answered ${answer.status}`);
    mkdirSync(dirname(copy), { recursive: true });
    writeFileSync(copy, Buffer.from(await answer.arrayBuffer()));
    console.log(`Downloaded ${file} of ${version}`);
  }
  return resolve(copy);
}

/** Throws a copy away that is not, byte for byte, what people get. Asking for the checksum is not a download. */
export async function dropWrongCopy(version, { system = SYSTEM, copies = COPIES } = {}) {
  const copy = copyOf(version, system, copies);
  if (!existsSync(copy)) return;
  const token = process.env.GITHUB_TOKEN;
  const answer = await fetch(`${RELEASES_API}/tags/v${version}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const assets = answer.ok ? (await answer.json()).assets : [];
  const published = assets.find((asset) => asset.name === FILES[system](version))?.digest;
  const found = `sha256:${createHash('sha256').update(readFileSync(copy)).digest('hex')}`;
  if (found === published) return;
  console.log(
    `The copy of ${version} is ${found}, the release has ${published ?? `(answer ${answer.status})`}`
  );
  rmSync(copy);
}

/** Puts the files of a release aside that are in `folder` already. */
export function keepCopies(folder, version, copies = COPIES) {
  for (const system of Object.keys(FILES)) {
    const copy = copyOf(version, system, copies);
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(join(folder, FILES[system](version)), copy);
  }
}

async function main([command, ...args]) {
  if (command === 'versions') {
    const target = JSON.parse(readFileSync('package.json', 'utf8')).version;
    const versions = new Set();
    for (const from of args.flatMap((arg) => arg.split(',')))
      versions.add(from === 'latest' ? await versionToUpdate(target) : from);
    console.log(`versions=${[...versions].join(' ')}`);
  } else if (command === 'get') {
    for (const version of args) {
      await dropWrongCopy(version);
      console.log(await publishedFile(version));
    }
  } else if (command === 'keep') {
    keepCopies(args[0], args[1]);
  } else {
    throw new Error(`Unknown command "${command}"`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
