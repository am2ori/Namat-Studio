/** Which published version an update test starts from. Used by desktop-upgrade-test.mjs and its -unix half. */
import { readFileSync } from 'node:fs';

export const RELEASES = 'https://github.com/am2ori/Namat-Studio/releases';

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
