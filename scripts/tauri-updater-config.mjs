#!/usr/bin/env node
/**
 * Prepares a desktop build that can update itself (used by .github/workflows/release.yml and
 * desktop-windows.yml; runnable by hand).
 *
 *   TAURI_UPDATER_PUBKEY=... TAURI_SIGNING_PRIVATE_KEY=... node scripts/tauri-updater-config.mjs
 *
 * When both keys are present and valid it writes `src-tauri/tauri.updater.conf.json` (an overlay that turns on
 * `bundle.createUpdaterArtifacts` and the `plugins.updater` section) and tells the workflow to build with
 * `--config` pointing at it. Otherwise it writes nothing and the build stays exactly as before: the app then has
 * no updater and never contacts any server. The keys themselves are never printed.
 *
 * Environment:
 *   TAURI_UPDATER_PUBKEY        the PUBLIC key (content of the `.pub` file from `tauri signer generate`)
 *   TAURI_SIGNING_PRIVATE_KEY   the private key, only checked for being present
 *   TAURI_UPDATER_ENDPOINT      optional, where `latest.json` is served (https); defaults to the repository's
 *                               latest published GitHub release
 *   GITHUB_REPOSITORY           `owner/name`, set by GitHub Actions
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const OVERLAY_PATH = 'src-tauri/tauri.updater.conf.json';

/** A minisign public key as Tauri stores it: one line of base64. */
const PUBKEY_RE = /^[A-Za-z0-9+/]{40,}={0,2}$/;
const REPOSITORY_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/**
 * Decides whether this build gets an updater.
 * Returns `{ enabled: false, reason }` or `{ enabled: true, config }`; throws on a key that is present but malformed
 * (shipping an app that silently never updates is worse than a failed build).
 */
export function buildUpdaterConfig({ pubkey, privateKey, endpoint, repository } = {}) {
  const key = (pubkey ?? '').trim();
  const hasPrivateKey = (privateKey ?? '').trim() !== '';
  if (key === '' && !hasPrivateKey) return { enabled: false, reason: 'no update key is configured' };
  if (key === '') return { enabled: false, reason: 'TAURI_UPDATER_PUBKEY (the public key) is missing' };
  if (!PUBKEY_RE.test(key)) {
    throw new Error(
      'TAURI_UPDATER_PUBKEY is not a Tauri public key: paste the whole content of the .pub file, one line'
    );
  }
  if (!hasPrivateKey)
    return { enabled: false, reason: 'TAURI_SIGNING_PRIVATE_KEY (the private key) is missing' };

  let url = (endpoint ?? '').trim();
  if (url === '') {
    const repo = (repository ?? '').trim();
    if (!REPOSITORY_RE.test(repo)) {
      throw new Error(
        'No update endpoint: set TAURI_UPDATER_ENDPOINT, or run inside GitHub Actions (GITHUB_REPOSITORY)'
      );
    }
    url = `https://github.com/${repo}/releases/latest/download/latest.json`;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`The update endpoint is not a valid URL: ${url}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('The update endpoint must use https: updates are never fetched over plain http');
  }

  return {
    enabled: true,
    config: {
      bundle: { createUpdaterArtifacts: true },
      plugins: { updater: { pubkey: key, endpoints: [url] } },
    },
  };
}

function main(env) {
  let result;
  try {
    result = buildUpdaterConfig({
      pubkey: env.TAURI_UPDATER_PUBKEY,
      privateKey: env.TAURI_SIGNING_PRIVATE_KEY,
      endpoint: env.TAURI_UPDATER_ENDPOINT,
      repository: env.GITHUB_REPOSITORY,
    });
  } catch (error) {
    console.error(`Updater configuration error: ${error.message}`);
    process.exit(1);
  }

  const outputs = [];
  if (result.enabled) {
    writeFileSync(OVERLAY_PATH, `${JSON.stringify(result.config, null, 2)}\n`);
    console.log(
      `In-app updates are ON for this build (endpoint: ${result.config.plugins.updater.endpoints[0]}).`
    );
    outputs.push('enabled=true', `args=--config ${OVERLAY_PATH}`);
  } else {
    console.log(`In-app updates are OFF for this build: ${result.reason}.`);
    outputs.push('enabled=false', 'args=');
  }
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.env);
