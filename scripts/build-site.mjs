#!/usr/bin/env node
// Builds the product page: copies site/ to dist-site/ and fills in what is never stored in the repository:
// the site's address, the support address and the publisher's name. Set them when you build:
//   SITE_URL=https://namat.example.com SUPPORT_EMAIL=help@example.com PUBLISHER='Example' node scripts/build-site.mjs
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Each placeholder of the pages, the variable that fills it, and the check of its value. */
const VALUES = [
  ['__SITE_URL__', 'SITE_URL', normalizeSiteUrl],
  ['__SUPPORT_EMAIL__', 'SUPPORT_EMAIL', supportEmail],
  ['__PUBLISHER__', 'PUBLISHER', publisherName],
];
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

function supportEmail(value) {
  const address = value?.trim();
  if (!address) throw new Error('SUPPORT_EMAIL is not set: the address people write to for help');
  if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(address)) {
    throw new Error(`SUPPORT_EMAIL is not a mail address: ${address}`);
  }
  return address;
}

/** The name goes into HTML, so what HTML reads as markup is written out. */
function publisherName(value) {
  const name = value?.trim();
  if (!name) throw new Error('PUBLISHER is not set: the name of who publishes the apps');
  return name.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/**
 * `values` holds the variables by name (SITE_URL, SUPPORT_EMAIL, PUBLISHER). A variable is needed as soon as a page
 * has its placeholder; every missing or wrong one is named before anything is written.
 */
export function buildSite({ src, out, values }) {
  const texts = walk(src).filter((file) => TEXT.has(extname(file)));
  const used = texts.map((file) => readFileSync(file, 'utf8')).join('\n');
  const filled = [];
  const faults = [];
  for (const [placeholder, name, check] of VALUES) {
    if (!used.includes(placeholder)) continue;
    try {
      filled.push([placeholder, check(values[name])]);
    } catch (e) {
      faults.push(e.message);
    }
  }
  if (faults.length) throw new Error(faults.join('\n'));

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(src, out, { recursive: true });
  let replaced = 0;
  for (const source of texts) {
    const file = join(out, relative(src, source));
    let text = readFileSync(file, 'utf8');
    for (const [placeholder, value] of filled) {
      replaced += text.split(placeholder).length - 1;
      text = text.replaceAll(placeholder, () => value);
    }
    writeFileSync(file, text);
  }
  return { replaced };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(fileURLToPath(import.meta.url), '..', '..');
  try {
    const { replaced } = buildSite({
      src: join(root, 'site'),
      out: join(root, 'dist-site'),
      values: process.env,
    });
    console.log(`Built dist-site/ (${replaced} placeholders filled in)`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
