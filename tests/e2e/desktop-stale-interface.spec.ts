import { test, expect, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { makeSamplePdf } from './helpers';

/**
 * After an in-app update the program file is new, but versions up to 2.2.2 kept showing the interface their
 * service worker had cached (a 2.2.2 program with a 2.2.1 window). These tests rebuild that state in a plain
 * browser: the server plays the interface embedded in the program, and the worker cannot reach it, so it answers
 * from its cache. On a computer with a web server on port 80 the worker reached that instead, and the window stayed
 * empty: also here.
 * The same is checked with real installers by `scripts/desktop-upgrade-test.mjs`.
 */
const DIST = resolve(process.cwd(), 'dist');
const SHELL_INIT = resolve(process.cwd(), 'src-tauri/src/shell-init.js');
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
/** Which interface the "program file" contains; visible in the page as `<meta name="test-build">`. */
let embedded = 'old';
/** What the old worker gets when it asks the "program file" for the page. */
let workerGets: 'nothing' | 'an empty page' = 'nothing';

test.describe.configure({ mode: 'serial' }); // the tests share the server and its `embedded` build

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = join(DIST, path === '/' ? 'index.html' : path);
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) {
      file = join(DIST, 'index.html');
    }
    let body: Buffer | string = readFileSync(file);
    if (extname(file) === '.html') {
      body = body.toString('utf8').replace('<head>', `<head><meta name="test-build" content="${embedded}">`);
    }
    if (path === '/sw.js') {
      // Filling the cache at install still works; answering a page from the program file does not.
      const answer =
        workerGets === 'nothing'
          ? `Promise.reject(new Error('unreachable'))`
          : `Promise.resolve(new Response('', { headers: { 'Content-Type': 'text/html' } }))`;
      body = `self.fetch = () => ${answer};\n${body.toString('utf8')}`;
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  });
  await new Promise<void>((ok) => server.listen(0, 'localhost', ok));
  const addr = server.address();
  origin = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

test.beforeEach(() => {
  workerGets = 'nothing';
});

test.afterAll(async () => {
  await new Promise((ok) => server.close(ok));
});

const shownBuild = (page: Page) =>
  page.evaluate(() => document.querySelector('meta[name="test-build"]')?.getAttribute('content') ?? null);

const leftovers = (page: Page) =>
  page.evaluate(async () => ({
    workers: (await navigator.serviceWorker.getRegistrations()).length,
    controlled: Boolean(navigator.serviceWorker.controller),
    caches: await caches.keys(),
  }));

const appIsUp = (page: Page) => expect(page.getByTestId('app-menu-bar')).toBeVisible();

/** What an installation of 2.2.2 or older looks like: a worker in control and the old interface cached. */
async function leaveOldInterfaceBehind(page: Page) {
  embedded = 'old';
  await page.goto(origin);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.evaluate(() => localStorage.setItem('kept_by_the_repair', 'yes'));
  await page.evaluate(
    () =>
      new Promise<void>((ok, fail) => {
        const open = indexedDB.open('kept_by_the_repair', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('files').put('my recent file', 'one');
        open.onsuccess = () => {
          open.result.close();
          ok();
        };
        open.onerror = () => fail(open.error);
      })
  );
  embedded = 'new'; // the update replaced the program file
}

const keptUserData = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<[string | null, unknown]>((ok, fail) => {
        const open = indexedDB.open('kept_by_the_repair', 1);
        open.onsuccess = () => {
          const read = open.result.transaction('files').objectStore('files').get('one');
          read.onsuccess = () => {
            open.result.close();
            ok([localStorage.getItem('kept_by_the_repair'), read.result]);
          };
        };
        open.onerror = () => fail(open.error);
      })
  );

/**
 * The desktop shell around the page: Rust commands (played by the test, so the queue of files to open survives
 * a reload like it does in Rust) and, unless `repair` is off, the script the shell injects into every page.
 */
async function openInShell(page: Page, { pdf = undefined as Buffer | undefined, repair = true } = {}) {
  const queue = pdf ? [{ name: 'double-clicked.pdf', fullPath: 'C:\\docs\\double-clicked.pdf' }] : [];
  const drains: string[] = [];
  await page.exposeBinding('__shellInvoke', async (_source, cmd: string, build: string) => {
    if (cmd === 'updater_enabled') return false;
    if (cmd === 'drain_pending_files') {
      drains.push(build);
      return queue.splice(0);
    }
    if (cmd === 'read_opened_file') return Array.from(pdf!);
    return null;
  });
  await page.addInitScript(() => {
    const w = window as unknown as {
      __shellInvoke: (cmd: string, build: string) => Promise<unknown>;
      __TAURI_INTERNALS__: unknown;
    };
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        const answer = await w.__shellInvoke(
          cmd,
          document.querySelector('meta[name="test-build"]')?.getAttribute('content') ?? 'unknown'
        );
        return cmd === 'read_opened_file' ? new Uint8Array(answer as number[]).buffer : answer;
      },
    };
  });
  if (repair) await page.addInitScript({ path: SHELL_INIT });
  return { drains };
}

test.describe('desktop interface after an update', () => {
  test('control: without the repair, the old interface stays on screen', async ({ page }) => {
    await leaveOldInterfaceBehind(page);
    await openInShell(page, { repair: false });
    await page.goto(origin);
    await appIsUp(page);
    expect(await shownBuild(page)).toBe('old');
  });

  test('shows the new interface at once and keeps the user’s files and settings', async ({ page }) => {
    await leaveOldInterfaceBehind(page);
    await openInShell(page);
    await page.goto(origin).catch(() => {}); // the first page is stopped on purpose
    await expect.poll(() => shownBuild(page).catch(() => null)).toBe('new');
    await appIsUp(page);
    expect(await leftovers(page)).toEqual({ workers: 0, controlled: false, caches: [] });
    expect(await keptUserData(page)).toEqual(['yes', 'my recent file']);

    // And it stays repaired: nothing registers a worker again.
    await page.reload();
    await appIsUp(page);
    await page.waitForTimeout(1500);
    expect(await shownBuild(page)).toBe('new');
    expect(await leftovers(page)).toEqual({ workers: 0, controlled: false, caches: [] });
  });

  for (const repair of [false, true]) {
    test(`an empty window ${repair ? 'is repaired too' : 'stays empty without the repair (control)'}`, async ({
      page,
    }) => {
      workerGets = 'an empty page';
      await leaveOldInterfaceBehind(page);
      await openInShell(page, { repair });
      await page.goto(origin).catch(() => {});
      if (repair) {
        await appIsUp(page);
        expect(await shownBuild(page)).toBe('new');
        expect(await leftovers(page)).toEqual({ workers: 0, controlled: false, caches: [] });
        expect(await keptUserData(page)).toEqual(['yes', 'my recent file']);
      } else {
        await page.waitForTimeout(2000);
        expect(await page.evaluate(() => document.body.childElementCount)).toBe(0);
      }
    });
  }

  test('a PDF opened by double-click survives the repair and is opened once, by the new interface', async ({
    page,
  }) => {
    await leaveOldInterfaceBehind(page);
    // A slow computer: without stopping the old page first, it would start and take the file before the reload.
    await page.addInitScript(() => {
      const find = ServiceWorkerContainer.prototype.getRegistrations;
      ServiceWorkerContainer.prototype.getRegistrations = async function () {
        await new Promise((ok) => setTimeout(ok, 2500));
        return find.call(this);
      };
    });
    const { drains } = await openInShell(page, { pdf: await makeSamplePdf(3) });
    await page.goto(origin).catch(() => {});
    await expect(page.getByText('1 / 3').first()).toBeVisible();
    expect(await shownBuild(page)).toBe('new');
    expect(drains).not.toContain('old');
  });

  test('a first start of the desktop app registers no service worker', async ({ page }) => {
    embedded = 'new';
    await openInShell(page);
    await page.goto(origin);
    await appIsUp(page);
    await page.waitForTimeout(1500);
    expect(await leftovers(page)).toEqual({ workers: 0, controlled: false, caches: [] });
  });

  test('the interface itself registers no worker in the desktop app, even without the shell script', async ({
    page,
  }) => {
    embedded = 'new';
    await openInShell(page, { repair: false });
    await page.goto(origin);
    await appIsUp(page);
    await page.waitForTimeout(1500);
    expect(await leftovers(page)).toEqual({ workers: 0, controlled: false, caches: [] });
  });

  test('gives up after two tries instead of reloading for ever when the worker cannot be removed', async ({
    page,
  }) => {
    await leaveOldInterfaceBehind(page);
    await page.addInitScript(() => {
      ServiceWorkerRegistration.prototype.unregister = async () => false;
    });
    await openInShell(page);
    let loads = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) loads += 1;
    });
    await page.goto(origin).catch(() => {});
    await appIsUp(page);
    await page.waitForTimeout(1500);
    expect(loads).toBeLessThanOrEqual(3);
  });
});
