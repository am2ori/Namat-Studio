#!/usr/bin/env node
/**
 * Release helper used by .github/workflows/release.yml (and runnable by hand).
 *
 *   node scripts/release-notes.mjs v2.1.0 [--notes release-notes.md]
 *
 * Refuses to continue (exit 1, with every problem listed) unless, for the given tag:
 *   - it looks like vMAJOR.MINOR.PATCH[-prerelease]
 *   - it matches the version in package.json
 *   - the desktop program file gets the same version (src-tauri/tauri.conf.json and Cargo.toml)
 *   - CHANGELOG.md has a non-empty "## [MAJOR.MINOR.PATCH]" section (not just "Unreleased")
 *   - the in-app changelog (src/version.ts) has an entry for that version
 * Then writes that CHANGELOG section as the release notes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TAG_RE = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** The body of "## [version]" in a Keep-a-Changelog file, or null when missing or empty. */
export function extractChangelogSection(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const heading = (l) => /^##\s+\[/.test(l);
  const start = lines.findIndex((l) => heading(l) && l.replace(/^##\s+\[/, '').startsWith(`${version}]`));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  if (end === -1) end = lines.length;
  const body = lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
  return body === '' ? null : body;
}

/** Everything that must be true before a tag may become a release. Returns the list of problems. */
export function checkRelease({ tag, packageVersion, changelog, versionTs, desktopVersions = {} }) {
  const problems = [];
  const match = TAG_RE.exec(tag ?? '');
  if (!match) {
    problems.push(`Tag "${tag}" is not of the form vMAJOR.MINOR.PATCH (for example v2.1.0)`);
    return problems;
  }
  const version = match[1];
  if (version !== packageVersion) {
    problems.push(`Tag ${tag} does not match package.json version ${packageVersion}`);
  }
  // The updater compares the program file's version, the window shows package.json's: if they differ, the app offers
  // the same update again and again.
  for (const [file, desktopVersion] of Object.entries(desktopVersions)) {
    if (desktopVersion !== version) {
      problems.push(`${file} has version ${desktopVersion ?? '(none)'}, not ${version}`);
    }
  }
  if (extractChangelogSection(changelog, version) === null) {
    problems.push(
      `CHANGELOG.md has no filled-in "## [${version}]" section (rename "Unreleased" when releasing)`
    );
  }
  if (!new RegExp(`version:\\s*['"]${version.replace(/\./g, '\\.')}['"]`).test(versionTs)) {
    problems.push(`src/version.ts (the in-app changelog) has no entry for ${version}`);
  }
  return problems;
}

function main(argv) {
  const tag = argv[0];
  const notesIdx = argv.indexOf('--notes');
  const notesPath = notesIdx !== -1 ? argv[notesIdx + 1] : undefined;
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const packageVersion = JSON.parse(read('package.json')).version;
  const changelog = read('CHANGELOG.md');
  const problems = checkRelease({
    tag,
    packageVersion,
    changelog,
    versionTs: read('src/version.ts'),
    desktopVersions: {
      'src-tauri/tauri.conf.json': JSON.parse(read('src-tauri/tauri.conf.json')).version,
      'src-tauri/Cargo.toml': /^version = "([^"]+)"/m.exec(read('src-tauri/Cargo.toml'))?.[1],
    },
  });
  if (problems.length > 0) {
    console.error(`Cannot release ${tag}:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  const notes = extractChangelogSection(changelog, TAG_RE.exec(tag)[1]);
  if (notesPath) writeFileSync(notesPath, `${notes}\n`);
  else console.log(notes);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
