import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { versionsBefore, versionToUpdate } from '../../scripts/published-release.mjs';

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
