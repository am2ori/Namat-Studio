// Tries the scenes of the store pictures (scenes.json) in Chromium, with the stand-in for the part of the phone that a
// browser does not have: each is reached by exactly the presses written there, in every size and both languages.
//
//   npm run build:mobile && node mobile/store-pictures/trial.mjs [size ...]
//
// Pictures go to controls-report/store-pictures/<size>/<language>/ (not in git). They show how the scenes look; the
// pictures of the stores are taken on the systems themselves.
/* global document -- used inside the page */
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { installNative } from '../../tests/mobile/native-stand-in.mjs';

const here = import.meta.dirname;
const root = resolve(here, '../..');
const { documents, sizes, scenes } = JSON.parse(readFileSync(resolve(here, 'scenes.json'), 'utf8'));
const out = resolve(root, 'controls-report/store-pictures');
const wanted = process.argv.slice(2);

const server = await preview({ configFile: resolve(root, 'vite.mobile.config.ts'), preview: { port: 4182 } });
const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
);
const problems = [];

/**
 * The front-most of the things of this name: behind a panel the same name may stand again. A name may carry on after a
 * comma ("Save, Unsaved changes").
 */
const button = async (page, words) => {
  const name = new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[,،])`);
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) {
    const inside = dialog.last().getByRole('button', { name });
    if (await inside.count()) return inside.first();
  }
  return page.getByRole('button', { name }).first();
};
const sheetOf = (page, number) =>
  page.locator(`[data-testid="reading-area"] [data-page-number="${number}"]`).first();
const onPage = async (page, number, [x, y]) => {
  const box = await sheetOf(page, number).boundingBox();
  return [box.x + box.width * x, box.y + box.height * y];
};
const drawn = (page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll('[data-page-number] canvas')].some((c) => c.width > 0)
  );

const GO = { ar: 'انتقال', en: 'Go' };
const PAGE_NUMBER = { ar: 'رقم الصفحة', en: 'Page number' };
const OPEN = { ar: 'فتح ملف', en: 'Open a file' };

async function step(page, phone, lang, s, size) {
  if (s.do === 'press') await (await button(page, s.words[lang])).click({ timeout: 5000 });
  else if (s.do === 'open') {
    const name = documents[s.document][lang];
    phone.next = [{ name, bytes: readFileSync(resolve(here, 'documents', lang, name)) }];
    await (await button(page, OPEN[lang])).click();
    await page.getByTestId('page-chip').waitFor();
    await drawn(page);
  } else if (s.do === 'waitQuiet') {
    await page.getByTestId('toast').waitFor({ state: 'detached', timeout: 12000 });
    // The page number at the corner fades by itself: a picture with it half gone looks broken.
    await page.waitForFunction(() => {
      const chip = document.querySelector('[data-testid="page-chip"]');
      return !chip || getComputedStyle(chip).opacity === '0';
    });
    await page.waitForTimeout(500);
  } else if (s.do === 'draw') {
    const pad = await page.getByRole('dialog').last().locator('canvas').first().boundingBox();
    for (const stroke of s.strokes) {
      const at = ([x, y]) => [pad.x + pad.width * x, pad.y + pad.height * y];
      await page.mouse.move(...at(stroke[0]));
      await page.mouse.down();
      for (const point of stroke.slice(1)) await page.mouse.move(...at(point), { steps: 4 });
      await page.mouse.up();
    }
  } else if (s.do === 'placeMark') {
    await page.waitForTimeout(400);
    const mark = await page.locator('[data-testid="reading-area"] [data-annotation-id]').last().boundingBox();
    const to = await onPage(page, s.page, s.middle[lang]);
    await page.mouse.move(mark.x + mark.width / 2, mark.y + mark.height / 2);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 8 });
    await page.mouse.up();
  } else if (s.do === 'show') {
    const area = page.getByTestId('reading-area');
    const view = await area.boundingBox();
    const sheet = await sheetOf(page, s.page).boundingBox();
    const own = s.bySize?.[size] ?? s;
    const [top, bottom] = [own.from, own.to].map((part) => sheet.y + sheet.height * (part[lang] ?? part));
    if (top < view.y || bottom > view.y + view.height) {
      await area.evaluate((el, by) => el.scrollBy(0, by), (top + bottom) / 2 - (view.y + view.height / 2));
      await page.waitForTimeout(700);
      await drawn(page);
    }
  } else if (s.do === 'tapPage') await page.mouse.click(...(await onPage(page, s.page, s.at[lang])));
  else if (s.do === 'drag') {
    await page.waitForTimeout(400);
    await page.mouse.move(...(await onPage(page, s.page, s.from[lang])));
    await page.mouse.down();
    await page.mouse.move(...(await onPage(page, s.page, s.to[lang])), { steps: 12 });
    await page.mouse.up();
  } else if (s.do === 'goToPage') {
    await page.getByTestId('page-chip').click();
    await page.getByLabel(PAGE_NUMBER[lang]).fill(String(s.page));
    await (await button(page, GO[lang])).click();
    await page.waitForTimeout(1200);
    await drawn(page);
  } else if (s.do === 'type') await page.getByRole('searchbox', { name: s.field[lang] }).fill(s.text[lang]);
  else if (s.do === 'enter') await page.keyboard.press('Enter');
  else if (s.do === 'hideKeyboard') await page.evaluate(() => document.activeElement?.blur());
  else if (s.do === 'switch') await page.getByRole('switch', { name: s.words[lang] }).click();
  else throw new Error(`A step nobody knows: ${s.do}`);
  await page.waitForTimeout(250);
}

for (const [size, { css, scale }] of Object.entries(sizes)) {
  if (wanted.length && !wanted.includes(size)) continue;
  for (const lang of ['ar', 'en']) {
    const folder = resolve(out, size, lang);
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    for (const [number, scene] of scenes.entries()) {
      const context = await browser.newContext({
        viewport: { width: css[0], height: css[1] },
        deviceScaleFactor: scale,
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => problems.push(`${size} ${lang} ${scene.id}: ${e.message}`));
      await page.addInitScript((l) => localStorage.setItem('namat_lang', l), lang);
      const phone = await installNative(page);
      await page.goto(server.resolvedUrls.local[0]);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      let at = 0;
      try {
        for (const s of scene.steps) {
          await step(page, phone, lang, s, size);
          at += 1;
        }
        await page.waitForTimeout(900);
        for (const words of scene.visible)
          await page
            .getByText(words[lang])
            .or(page.getByRole('button', { name: words[lang] }))
            .first()
            .waitFor({ timeout: 3000 });
        if (await page.getByTestId('toast').count())
          problems.push(`${size} ${lang} ${scene.id}: a message is on the screen`);
      } catch (error) {
        problems.push(`${size} ${lang} ${scene.id}, step ${at + 1}: ${error.message.split('\n')[0]}`);
      }
      await page.screenshot({ path: resolve(folder, `${number + 1}-${scene.id}.png`) });
      await context.close();
    }
  }
}

await browser.close();
await new Promise((done) => server.httpServer.close(done));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Pictures are in ${out}`);
