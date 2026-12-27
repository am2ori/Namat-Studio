import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { checkReleaseFiles, checksums } from '../../scripts/release-checksums.mjs';

const VERSION = '2.2.3';
const RELEASE = `https://github.com/am2ori/Namat-Studio/releases/download/v${VERSION}`;
const SETUP = `Namat.Studio_${VERSION}_x64-setup.exe`;
const APP_IMAGE = `Namat.Studio_${VERSION}_amd64.AppImage`;
const MAC = 'Namat.Studio_universal.app.tar.gz';

const update = (name: string) => ({ url: `${RELEASE}/${name}`, signature: `signed ${name}` });
const feed = () => ({
  version: VERSION,
  platforms: {
    'windows-x86_64': update(SETUP),
    'darwin-aarch64': update(MAC),
    'darwin-x86_64': update(MAC),
    'linux-x86_64': update(APP_IMAGE),
  } as Record<string, { url: string; signature: string }>,
});

function release(latest: unknown = feed()): Map<string, Buffer> {
  const names = [
    `namat-studio-web-${VERSION}.zip`,
    `namat-studio-${VERSION}.sbom.cdx.json`,
    SETUP,
    `Namat.Studio_${VERSION}_x64_en-US.msi`,
    `Namat.Studio_${VERSION}_universal.dmg`,
    APP_IMAGE,
    `Namat.Studio_${VERSION}_amd64.deb`,
    `Namat.Studio-${VERSION}-1.x86_64.rpm`,
    MAC,
  ];
  const files = new Map(names.map((name) => [name, Buffer.from(name)]));
  for (const name of [SETUP, APP_IMAGE, MAC]) files.set(`${name}.sig`, Buffer.from(`signed ${name}\n`));
  files.set('latest.json', Buffer.from(JSON.stringify(latest)));
  return files;
}

describe('checkReleaseFiles', () => {
  it('accepts a complete release', () => {
    expect(checkReleaseFiles(release(), VERSION)).toEqual([]);
  });

  it('accepts the addresses of a draft, which point to the latest release', () => {
    const latest = feed();
    for (const platform of Object.values(latest.platforms)) {
      platform.url = platform.url.replace(`/download/v${VERSION}/`, '/latest/download/');
    }
    expect(checkReleaseFiles(release(latest), VERSION)).toEqual([]);
  });

  it('names an installer that is missing', () => {
    const files = release();
    files.delete(`Namat.Studio_${VERSION}_universal.dmg`);
    expect(checkReleaseFiles(files, VERSION)).toEqual([`Namat.Studio_${VERSION}_universal.dmg is missing`]);
  });

  it('refuses a feed that lost one system', () => {
    const latest = feed();
    delete latest.platforms['linux-x86_64'];
    expect(checkReleaseFiles(release(latest), VERSION)).toEqual([
      'latest.json has no update for linux-x86_64',
    ]);
  });

  it('refuses a feed that would not update: old version, other release, missing file, other signature', () => {
    const latest = feed();
    latest.version = '2.2.2';
    latest.platforms['windows-x86_64'].url = latest.platforms['windows-x86_64'].url.replace(
      '/v2.2.3/',
      '/v2.2.2/'
    );
    latest.platforms['darwin-aarch64'] = update('gone.tar.gz');
    latest.platforms['linux-x86_64'].signature = 'something else';
    const problems = checkReleaseFiles(release(latest), VERSION).join('\n');
    expect(problems).toContain('offers 2.2.2, not 2.2.3');
    expect(problems).toContain('sends windows-x86_64 to another release');
    expect(problems).toContain('gone.tar.gz, which is not in the release');
    expect(problems).toContain(`another signature for ${APP_IMAGE}`);
  });

  it('needs a feed only when the update packages are signed', () => {
    const files = release();
    files.delete('latest.json');
    expect(checkReleaseFiles(files, VERSION)).toEqual(['latest.json is missing']);
    for (const name of [...files.keys()]) if (name.endsWith('.sig')) files.delete(name);
    expect(checkReleaseFiles(files, VERSION)).toEqual([]);
  });
});

describe('checksums', () => {
  it('covers every file except itself, in the format of sha256sum', () => {
    const files = new Map([
      ['b.exe', Buffer.from('abc')],
      ['SHA256SUMS.txt', Buffer.from('an older list')],
      ['a.zip', Buffer.from('')],
    ]);
    expect(checksums(files)).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  a.zip\n' +
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  b.exe\n'
    );
  });
});
