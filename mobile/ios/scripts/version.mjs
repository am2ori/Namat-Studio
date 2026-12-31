// Writes App/App/Version.xcconfig from the version in package.json. CFBundleShortVersionString is that version;
// CFBundleVersion is MAJOR*1000000 + MINOR*1000 + PATCH, so it grows whenever the version grows and can never go
// backwards. A second upload of the same version adds NAMAT_BUILD: 2002005.1, 2002005.2, ...
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function versionSettings(version, build = '') {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!parts) throw new Error(`"${version}" is not MAJOR.MINOR.PATCH`);
  const [major, minor, patch] = parts.slice(1).map(Number);
  if (minor > 999 || patch > 999) throw new Error(`MINOR and PATCH must stay below 1000: ${version}`);
  if (build !== '' && !/^[1-9]\d{0,3}$/.test(build)) throw new Error(`NAMAT_BUILD must be 1 to 9999: "${build}"`);
  const number = major * 1_000_000 + minor * 1000 + patch;
  return { marketing: version, build: build === '' ? `${number}` : `${number}.${build}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url));
  const { version } = JSON.parse(readFileSync(resolve(here, '../../../package.json'), 'utf8'));
  const settings = versionSettings(version, process.env.NAMAT_BUILD ?? '');
  writeFileSync(
    resolve(here, '../App/App/Version.xcconfig'),
    `// Written by scripts/version.mjs, do not edit.\nMARKETING_VERSION = ${settings.marketing}\nCURRENT_PROJECT_VERSION = ${settings.build}\n`
  );
  console.log(`CFBundleShortVersionString ${settings.marketing}, CFBundleVersion ${settings.build}`);
}
