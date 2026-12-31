import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import * as published from '../../scripts/published-release.mjs';

const { dropWrongCopy, keepCopies, publishedFile, versionsBefore, versionToUpdate } = published;

const CHANGELOG = '## [Unreleased]\n\n## [2.10.0] - x\n\n## [2.2.3] - x\n\n## [2.2.2] - x\n\n## [2.2.0]\n';

/** GitHub with `latest` as the latest release and `published` as all of them. */
function fakeGitHub(latest: string, published: string[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('/latest/download/')
        ? { ok: true, json: async () => ({ version: latest }) }
        : { ok: published.some((version) => url.includes(`/v${version}/`)) }
    )
  );
}

describe('the version an update test starts from', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('orders versions by number, not by text', () => {
    expect(versionsBefore('2.10.0', CHANGELOG)).toEqual(['2.2.3', '2.2.2', '2.2.0']);
    expect(versionsBefore('2.2.3', CHANGELOG)).toEqual(['2.2.2', '2.2.0']);
  });

  it('is the latest release while a newer version is being prepared', async () => {
    fakeGitHub('2.2.2', ['2.2.2', '2.2.1']);
    expect(await versionToUpdate('2.2.3')).toBe('2.2.2');
  });

  it('is the release before it once that version is published, skipping what never was', async () => {
    fakeGitHub('2.2.3', ['2.2.3', '2.2.1']); // the real CHANGELOG.md has 2.2.2 in between
    expect(await versionToUpdate('2.2.3')).toBe('2.2.1');
  });
});

describe('the file of a published version', () => {
  const NAMES = {
    Windows: 'Namat.Studio_2.2.5_x64-setup.exe',
    macOS: 'Namat.Studio_universal.app.tar.gz',
    Linux: 'Namat.Studio_2.2.5_amd64.AppImage',
  };
  let folder: string;
  let copies: string;
  let options: { system: string; copies: string };

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    folder = mkdtempSync(join(tmpdir(), 'namat-published-'));
    copies = join(folder, 'copies');
    options = { system: 'Windows', copies };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true, force: true });
  });

  /** The downloads GitHub would count; asking for the checksum is none. */
  function fakeRelease(content: string) {
    const downloads: string[] = [];
    const digest = `sha256:${createHash('sha256').update(content).digest('hex')}`;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.startsWith('https://api.github.com/'))
        return { ok: true, json: async () => ({ assets: [{ name: NAMES.Windows, digest }] }) };
      downloads.push(url);
      return { ok: true, arrayBuffer: async () => new TextEncoder().encode(content).buffer };
    });
    return downloads;
  }

  it('is downloaded once and then taken from the copy', async () => {
    const downloads = fakeRelease('installer');
    const first = await publishedFile('2.2.5', options);
    await dropWrongCopy('2.2.5', options);
    expect(await publishedFile('2.2.5', options)).toBe(first);
    expect(readFileSync(first, 'utf8')).toBe('installer');
    expect(downloads).toEqual([expect.stringContaining(`/download/v2.2.5/${NAMES.Windows}`)]);
  });

  it('is not downloaded at all when the release was put aside, on any system', async () => {
    for (const name of Object.values(NAMES)) writeFileSync(join(folder, name), name);
    keepCopies(folder, '2.2.5', copies);
    const downloads = fakeRelease(NAMES.Windows);
    await dropWrongCopy('2.2.5', options);
    for (const [system, name] of Object.entries(NAMES))
      expect(readFileSync(await publishedFile('2.2.5', { system, copies }), 'utf8')).toBe(name);
    expect(downloads).toEqual([]);
  });

  it('is downloaded again when the copy is not what people get', async () => {
    fakeRelease('an earlier draft');
    const copy = await publishedFile('2.2.5', options);
    const downloads = fakeRelease('installer');
    await dropWrongCopy('2.2.5', options);
    expect(existsSync(copy)).toBe(false);
    expect(readFileSync(await publishedFile('2.2.5', options), 'utf8')).toBe('installer');
    expect(downloads).toHaveLength(1);
  });

  it('says so when it cannot be downloaded, and keeps nothing', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 404 }));
    await expect(publishedFile('2.2.5', options)).rejects.toThrow('404');
    expect(existsSync(join(copies, 'Windows', '2.2.5', NAMES.Windows))).toBe(false);
  });
});
