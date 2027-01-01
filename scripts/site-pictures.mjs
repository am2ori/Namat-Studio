// Pictures of the product page's text pages at phone and desktop width: `npm run site:pictures` writes them to
// controls-report/site/ (not in git). The address and the publisher in them are invented.
/* global document, innerWidth -- used inside the page */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { buildSite } from './build-site.mjs';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'controls-report/site');
const built = join(out, 'built');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
buildSite({
  src: join(root, 'site'),
  out: built,
  values: { SITE_URL: 'https://namat.example.com', SUPPORT_EMAIL: 'help@example.com', PUBLISHER: 'Example' },
});

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
// served with the security policy of the real host, so that what it blocks is missing here too
const policy = /Content-Security-Policy: (.*)/.exec(readFileSync(join(built, '_headers'), 'utf8'))[1];
const server = createServer((request, response) => {
  let file = join(built, new URL(request.url, 'http://x').pathname);
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  const found = existsSync(file);
  if (!found) file = join(built, '404.html');
  response.writeHead(found ? 200 : 404, {
    'content-type': TYPES[extname(file)] ?? 'text/plain',
    'content-security-policy': policy,
  });
  response.end(readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
);
const problems = [];
for (const [device, width] of [
  ['phone', 360],
  ['desktop', 1280],
]) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  const paths = ['privacy/', 'support/', 'app/privacy/', 'app/support/'].flatMap((p) => [p, `en/${p}`]);
  for (const path of [...paths, 'no-such-page']) {
    await page.goto(url + path);
    await page.evaluate(() => document.fonts.ready);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) problems.push(`${device} /${path} scrolls sideways by ${over}`);
    await page.screenshot({
      path: join(out, `${device}-${path.replace(/\/$/, '').replaceAll('/', '-')}.png`),
      fullPage: true,
    });
  }
  await page.close();
}
await browser.close();
server.close();
rmSync(built, { recursive: true, force: true });
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Pictures in ${out}`);
