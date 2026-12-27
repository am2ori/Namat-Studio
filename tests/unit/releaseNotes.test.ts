import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { checkRelease, extractChangelogSection } from '../../scripts/release-notes.mjs';

const CHANGELOG = `# Changelog

## [Unreleased]

### Added
- Something not released yet.

## [2.1.0]

### Fixed
- A bug.

### Added
- A feature.

## [2.0.1]
- Hotfix.

## [2.0.0]
- Initial public release.
`;

const VERSION_TS = `export const CHANGELOG = [
  { version: '2.1.0', date: '2027-01-01' },
  { version: "2.0.0", date: '2026-10-23' },
];`;

describe('extractChangelogSection', () => {
  it('returns exactly the section of the requested version', () => {
    const notes = extractChangelogSection(CHANGELOG, '2.1.0');
    expect(notes).toContain('- A bug.');
    expect(notes).toContain('- A feature.');
    expect(notes).not.toContain('Hotfix');
    expect(notes).not.toContain('Something not released yet');
    expect(extractChangelogSection(CHANGELOG, '2.0.1')).toBe('- Hotfix.');
  });

  it('does not mix up versions that share a prefix (2.1.0 vs 2.1.01 / 2.1.0-rc.1)', () => {
    const text = '## [2.1.0-rc.1]\n- candidate\n\n## [2.1.0]\n- final\n';
    expect(extractChangelogSection(text, '2.1.0')).toBe('- final');
    expect(extractChangelogSection(text, '2.1.0-rc.1')).toBe('- candidate');
  });

  it('returns null for a missing or empty section', () => {
    expect(extractChangelogSection(CHANGELOG, '9.9.9')).toBeNull();
    expect(extractChangelogSection('## [1.0.0]\n\n## [0.9.0]\n- x\n', '1.0.0')).toBeNull();
  });

  it('handles Windows line endings and a last section with no trailing heading', () => {
    expect(extractChangelogSection('## [1.0.0]\r\n- a\r\n', '1.0.0')).toBe('- a');
  });
});

describe('checkRelease', () => {
  const ok = { tag: 'v2.1.0', packageVersion: '2.1.0', changelog: CHANGELOG, versionTs: VERSION_TS };

  it('accepts a consistent release', () => {
    expect(checkRelease(ok)).toEqual([]);
  });

  it('rejects a desktop program version that differs from the interface version', () => {
    const files = { 'src-tauri/tauri.conf.json': '2.1.0', 'src-tauri/Cargo.toml': '2.1.0' };
    expect(checkRelease({ ...ok, desktopVersions: files })).toEqual([]);
    expect(
      checkRelease({ ...ok, desktopVersions: { ...files, 'src-tauri/tauri.conf.json': '2.0.0' } })
    ).toEqual(['src-tauri/tauri.conf.json has version 2.0.0, not 2.1.0']);
    expect(checkRelease({ ...ok, desktopVersions: { 'src-tauri/Cargo.toml': undefined } })).toHaveLength(1);
  });

  it('rejects a tag that is not a version', () => {
    expect(checkRelease({ ...ok, tag: 'release-2' })[0]).toMatch(/not of the form/);
    expect(checkRelease({ ...ok, tag: '2.1.0' })[0]).toMatch(/not of the form/);
  });

  it('lists every problem: wrong package.json version, empty changelog section, missing in-app entry', () => {
    const problems = checkRelease({
      tag: 'v2.2.0',
      packageVersion: '2.1.0',
      changelog: CHANGELOG,
      versionTs: VERSION_TS,
    });
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toMatch(/package\.json/);
    expect(problems.join('\n')).toMatch(/CHANGELOG\.md/);
    expect(problems.join('\n')).toMatch(/src\/version\.ts/);
  });

  it('does not accept "Unreleased" as a release', () => {
    expect(checkRelease({ ...ok, tag: 'v0.0.1', packageVersion: '0.0.1' }).join()).toMatch(/CHANGELOG\.md/);
  });
});
