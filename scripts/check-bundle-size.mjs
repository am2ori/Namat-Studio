#!/usr/bin/env node
// Fails the build when the JavaScript needed to START the app grows past its budget.
// "Initial" = the entry script plus everything index.html preloads; lazily loaded chunks
// (pdf-lib, dialogs, page organizer, ...) are not counted because they are fetched on demand.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const BUDGET_KB_GZIP = Number(process.env.BUNDLE_BUDGET_KB ?? 230);
const dist = process.argv[2] ?? 'dist';

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const urls = [
  ...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g),
  ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="([^"]+)"/g),
].map((m) => m[1]);

if (urls.length === 0) {
  console.error(`No module scripts found in ${join(dist, 'index.html')}: did the build run?`);
  process.exit(2);
}

let total = 0;
for (const url of urls) {
  const gz = gzipSync(readFileSync(join(dist, url))).length;
  total += gz;
  console.log(`${(gz / 1024).toFixed(1).padStart(7)} KB gzip  ${url}`);
}
const totalKb = total / 1024;
console.log(`${totalKb.toFixed(1).padStart(7)} KB gzip  initial JavaScript (budget ${BUDGET_KB_GZIP} KB)`);

if (totalKb > BUDGET_KB_GZIP) {
  console.error(
    `\nInitial JavaScript is over budget by ${(totalKb - BUDGET_KB_GZIP).toFixed(1)} KB. ` +
      'Load the new code on demand (React.lazy / dynamic import) or raise the budget on purpose.'
  );
  process.exit(1);
}
