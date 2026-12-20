#!/usr/bin/env node
// Builds the product page: copies site/ to dist-site/ and fills in the real address.
// The address is never stored in the repository. Set it when you build:
//   SITE_URL=https://namat.example.com node scripts/build-site.mjs
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLACEHOLDER = '__SITE_URL__';
const TEXT = new Set(['.html', '.xml', '.txt']);

/** Returns the address without a trailing slash, or throws with a message that says what to fix. */
export function normalizeSiteUrl(value) {
  if (!value) throw new Error('SITE_URL is not set. Example: SITE_URL=https://namat.example.com');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`SITE_URL is not a valid address: ${value}`);
  }
  if (url.protocol !== 'https:') throw new Error('SITE_URL must start with https://');
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('SITE_URL must be the bare site address, with no path (https://namat.example.com)');
  }
  return url.origin;
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

export function buildSite({ src, out, siteUrl }) {
  const origin = normalizeSiteUrl(siteUrl);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(src, out, { recursive: true });
  let replaced = 0;
  for (const file of walk(out)) {
    if (!TEXT.has(extname(file))) continue;
    const before = readFileSync(file, 'utf8');
    if (!before.includes(PLACEHOLDER)) continue;
    replaced += before.split(PLACEHOLDER).length - 1;
    writeFileSync(file, before.replaceAll(PLACEHOLDER, origin));
  }
  return { origin, replaced };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  try {
    const { origin, replaced } = buildSite({
      src: join(root, 'site'),
      out: join(root, 'dist-site'),
      siteUrl: process.env.SITE_URL,
    });
    console.log(`Built dist-site/ for ${origin} (${replaced} addresses filled in)`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
