import { test, expect } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { makeSamplePdf } from './helpers';

/**
 * Serves the production build from `dist/` on `localhost` (the app unregisters its service worker on
 * 127.0.0.1), and lets the test pretend that a new build was deployed by changing the worker's BUILD_ID.
 */
const DIST = resolve(process.cwd(), 'dist'); // Playwright runs from the project root
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

let server: Server;
let origin = '';
let buildId = 100;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = join(DIST, path === '/' ? 'index.html' : path);
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) {
      file = join(DIST, 'index.html');
    }
    let body: Buffer | string = readFileSync(file);
    if (path === '/sw.js') {
      body = body.toString('utf8').replace(/const BUILD_ID = "\d+"/, `const BUILD_ID = "${buildId}"`);
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(body);
  });
  await new Promise<void>((ok) => server.listen(0, 'localhost', ok));
  const addr = server.address();
  origin = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

test.afterAll(async () => {
  await new Promise((ok) => server.close(ok));
});

type MarkedWindow = Window & { __stillTheSamePage?: boolean };

const cacheNames = (page: import('@playwright/test').Page) =>
  page.evaluate(async () => (await caches.keys()).sort());

async function deployNewBuild(page: import('@playwright/test').Page, id: number) {
  buildId = id;
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  });
}

test('a new version waits for the user, then updates this page only, keeping the previous cache', async ({ page }) => {
  buildId = 100;
  await page.goto(origin);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.getByTestId('update-banner')).toHaveCount(0); // first install is not an "update"
  expect(await cacheNames(page)).toEqual(['uts-pdf-studio-100']);

  // A new build is deployed: it installs in the background but does NOT take over by itself.
  await page.evaluate(() => ((window as MarkedWindow).__stillTheSamePage = true));
  await deployNewBuild(page, 200);
  await expect(page.getByTestId('update-banner')).toBeVisible();
  expect(await cacheNames(page)).toEqual(['uts-pdf-studio-100', 'uts-pdf-studio-200']);
  expect(await page.evaluate(() => (window as MarkedWindow).__stillTheSamePage)).toBe(true);

  // The user agrees: the worker takes over and the page reloads itself.
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'تحديث الآن' }).click();
  await reloaded;
  expect(await page.evaluate(() => (window as MarkedWindow).__stillTheSamePage)).toBeUndefined();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.getByTestId('update-banner')).toHaveCount(0);
  // The previous build's cache stays so a page that is still open can load its lazy chunks.
  expect(await cacheNames(page)).toEqual(['uts-pdf-studio-100', 'uts-pdf-studio-200']);

  // One build later, the oldest cache is finally removed.
  await deployNewBuild(page, 300);
  await expect(page.getByTestId('update-banner')).toBeVisible();
  const reloadedAgain = page.waitForEvent('load');
  await page.getByRole('button', { name: 'تحديث الآن' }).click();
  await reloadedAgain;
  await expect.poll(async () => (await cacheNames(page)).join()).toBe(
    'uts-pdf-studio-200,uts-pdf-studio-300'
  );
});

test('updating is blocked while a document has unsaved changes, and "later" hides the banner', async ({ page }) => {
  buildId = 400;
  await page.goto(origin);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);

  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: await makeSamplePdf(3),
  });
  await page.getByText('1 / 3').first().waitFor();
  await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
  await page.locator('input[type=checkbox]').nth(0).check();
  await page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية').fill('DRAFT');
  await expect(page.getByTestId('unsaved-dot')).toHaveCount(1);

  await deployNewBuild(page, 500);
  const banner = page.getByTestId('update-banner');
  await expect(banner).toBeVisible();
  await expect(page.getByRole('button', { name: 'تحديث الآن' })).toBeDisabled();
  await expect(banner).toContainText('احفظ تعديلاتك أولاً');

  await page.getByRole('button', { name: 'لاحقاً' }).click();
  await expect(banner).toHaveCount(0);
});
