import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script without type declarations
import { buildUpdaterConfig } from '../../scripts/tauri-updater-config.mjs';

// The shape of a real key: base64 of "untrusted comment: minisign public key: ...\nRW...".
const PUBKEY = 'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDg1MjkyNjI3RjAwMkFEQkMKUldT';
const REPO = 'owner/app';

describe('updater build configuration', () => {
  it('leaves the build untouched when no key is configured', () => {
    expect(buildUpdaterConfig({ repository: REPO })).toEqual({
      enabled: false,
      reason: 'no update key is configured',
    });
    expect(buildUpdaterConfig({ pubkey: '  ', privateKey: '', repository: REPO }).enabled).toBe(false);
    expect(buildUpdaterConfig().enabled).toBe(false);
  });

  it('stays off, and says which half is missing, when only one of the two keys is set', () => {
    const noPrivate = buildUpdaterConfig({ pubkey: PUBKEY, repository: REPO });
    expect(noPrivate.enabled).toBe(false);
    expect(noPrivate.reason).toContain('private key');
    const noPublic = buildUpdaterConfig({ privateKey: 'secret', repository: REPO });
    expect(noPublic.enabled).toBe(false);
    expect(noPublic.reason).toContain('public key');
  });

  it('turns on updater artifacts and the updater section, pointing at the latest GitHub release by default', () => {
    const result = buildUpdaterConfig({ pubkey: ` ${PUBKEY}\n`, privateKey: 'secret', repository: REPO });
    expect(result).toEqual({
      enabled: true,
      config: {
        bundle: { createUpdaterArtifacts: true },
        plugins: {
          updater: {
            pubkey: PUBKEY,
            endpoints: ['https://github.com/owner/app/releases/latest/download/latest.json'],
          },
        },
      },
    });
  });

  it('uses the endpoint the owner chose', () => {
    const result = buildUpdaterConfig({
      pubkey: PUBKEY,
      privateKey: 'secret',
      endpoint: 'https://updates.example.com/{{target}}/latest.json',
    });
    expect(result.config.plugins.updater.endpoints).toEqual([
      'https://updates.example.com/{{target}}/latest.json',
    ]);
  });

  it('refuses plain http and unreadable endpoints', () => {
    const base = { pubkey: PUBKEY, privateKey: 'secret' };
    expect(() => buildUpdaterConfig({ ...base, endpoint: 'http://updates.example.com/latest.json' })).toThrow(
      /https/
    );
    expect(() => buildUpdaterConfig({ ...base, endpoint: 'not a url' })).toThrow(/valid URL/);
  });

  it('refuses a public key that was pasted wrongly, instead of shipping an app that never updates', () => {
    const base = { privateKey: 'secret', repository: REPO };
    expect(() =>
      buildUpdaterConfig({ ...base, pubkey: 'untrusted comment: minisign public key: ABC\nRWQ' })
    ).toThrow(/public key/);
    expect(() => buildUpdaterConfig({ ...base, pubkey: 'short' })).toThrow(/public key/);
  });

  it('needs a repository or an endpoint to know where updates live', () => {
    expect(() => buildUpdaterConfig({ pubkey: PUBKEY, privateKey: 'secret' })).toThrow(/endpoint/);
    expect(() =>
      buildUpdaterConfig({ pubkey: PUBKEY, privateKey: 'secret', repository: 'not-a-repo' })
    ).toThrow(/endpoint/);
  });
});
