#!/usr/bin/env node
/**
 * Last step of a release (.github/workflows/release.yml), over a folder with every file of the draft:
 *
 *   node scripts/release-checksums.mjs <folder> <version>
 *
 * Refuses the release (exit 1, with every problem listed) when an installer is missing or when `latest.json`, the file
 * the installed apps read, does not offer exactly these files on every system. Then writes `SHA256SUMS.txt` over all.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SUMS = 'SHA256SUMS.txt';
const FEED = 'latest.json';
/** Systems with an in-app update. Three machines write latest.json at the same time, so one can get lost. */
const SYSTEMS = ['windows-x86_64', 'darwin-aarch64', 'darwin-x86_64', 'linux-x86_64'];

const expectedFiles = (version) => [
  `namat-studio-web-${version}.zip`,
  `namat-studio-${version}.sbom.cdx.json`,
  `Namat.Studio_${version}_x64-setup.exe`,
  `Namat.Studio_${version}_x64_en-US.msi`,
  `Namat.Studio_${version}_universal.dmg`,
  `Namat.Studio_${version}_amd64.AppImage`,
  `Namat.Studio_${version}_amd64.deb`,
  `Namat.Studio-${version}-1.x86_64.rpm`,
];

/** `files` maps the name of every release file to its content. Returns the list of problems. */
export function checkReleaseFiles(files, version) {
  const problems = expectedFiles(version)
    .filter((name) => !files.has(name))
    .map((name) => `${name} is missing`);

  if (!files.has(FEED)) {
    // Without an update key there are no signed packages and no feed: a release that never updates itself.
    if ([...files.keys()].some((name) => name.endsWith('.sig'))) problems.push(`${FEED} is missing`);
    return problems;
  }
  const feed = JSON.parse(files.get(FEED).toString('utf8'));
  if (feed.version !== version) problems.push(`${FEED} offers ${feed.version}, not ${version}`);
  for (const system of SYSTEMS) {
    if (!feed.platforms?.[system]) problems.push(`${FEED} has no update for ${system}`);
  }
  for (const [system, { url, signature }] of Object.entries(feed.platforms ?? {})) {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop());
    if (!files.has(name)) {
      problems.push(`${FEED} sends ${system} to ${name}, which is not in the release`);
    } else if (files.get(`${name}.sig`)?.toString('utf8').trim() !== signature?.trim()) {
      problems.push(`${FEED} has another signature for ${name} than ${name}.sig: ${system} would refuse it`);
    }
    // While the release is a draft, its feed is written with the address the files get once it is the latest.
    if (!url.includes(`/download/v${version}/`) && !url.includes('/latest/download/'))
      problems.push(`${FEED} sends ${system} to another release: ${url}`);
  }
  return problems;
}

/** The text of SHA256SUMS.txt, as `sha256sum -c` reads it. */
export function checksums(files) {
  return [...files]
    .filter(([name]) => name !== SUMS)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, content]) => `${createHash('sha256').update(content).digest('hex')}  ${name}\n`)
    .join('');
}

function main([folder, version]) {
  if (!folder || !version) {
    console.error('Usage: node scripts/release-checksums.mjs <folder> <version>');
    return 1;
  }
  const files = new Map(readdirSync(folder).map((name) => [name, readFileSync(join(folder, name))]));
  const problems = checkReleaseFiles(files, version);
  if (problems.length) {
    console.error(`The release is not complete:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    return 1;
  }
  const text = checksums(files);
  writeFileSync(join(folder, SUMS), text);
  console.log(text);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
