// Pictures of the main screens of the phone and tablet interface: `npm run mobile:pictures` writes them to
// controls-report/mobile/ (not in git). It builds the phone interface, serves it and uses it as a person would.
/* global document, window -- used inside the page */
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { makeSample, SAMPLE_NAME } from './mobile-sample.mjs';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'controls-report/mobile');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const server = await preview({ configFile: resolve(root, 'vite.mobile.config.ts'), preview: { port: 4182 } });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
);
const samples = { ar: await makeSample(browser, 'ar'), en: await makeSample(browser, 'en') };
const problems = [];

const WORDS = {
  ar: {
    comment: 'تعليق',
    rect: 'مستطيل',
    more: 'المزيد',
    tools: 'أدوات',
    watermark: 'علامة مائية',
    pages: 'الصفحات',
    select: 'تحديد الصفحات',
    back: 'العودة إلى الملفات',
    close: 'إغلاق',
    done: 'تم',
  },
  en: {
    comment: 'Comment',
    rect: 'Box',
    more: 'More',
    tools: 'Tools',
    watermark: 'Watermark',
    pages: 'Pages',
    select: 'Select pages',
    back: 'Back to files',
    close: 'Close',
    done: 'Done',
  },
};

async function start(lang, theme, size) {
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    colorScheme: theme,
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${lang} ${theme}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${lang} ${theme}: ${m.text()}`));
  await page.addInitScript((l) => localStorage.setItem('namat_lang', l), lang);
  await page.goto(url);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  return page;
}

const open = async (page, lang) => {
  // The page has no file field: the picker is stood in for.
  await page.evaluate(
    ([name, base64]) => {
      window.showOpenFilePicker = async () => {
        const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, {
          type: 'application/pdf',
        });
        return [{ name, getFile: async () => file }];
      };
    },
    [SAMPLE_NAME[lang], samples[lang].toString('base64')]
  );
  await button(page, lang === 'ar' ? 'فتح ملف' : 'Open a file').click();
  await page.getByTestId('page-chip').waitFor();
  await drawn(page);
};
const drawn = async (page) => {
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-page-number="1"] canvas');
    return canvas && canvas.width > 0 && !document.querySelector('[data-testid="toast"]');
  });
  await page.waitForTimeout(400); // the sheet and toast are gone, the pictures of the pages are in
};
const shot = (page, name) => page.screenshot({ path: resolve(out, `${name}.png`) });
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function drawBox(page, lang) {
  const w = WORDS[lang];
  await button(page, w.comment).click();
  await button(page, w.rect).click();
  // inside what is visible of the page, whatever the window
  const area = await page.getByTestId('reading-area').boundingBox();
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.7, area.y + area.height * 0.7, { steps: 8 });
  await page.mouse.up();
  await page
    .getByRole('toolbar', { name: lang === 'ar' ? 'خيارات العنصر المحدد' : 'Options of the chosen item' })
    .waitFor();
  await page.waitForTimeout(300);
}

for (const lang of ['ar', 'en']) {
  for (const theme of lang === 'ar' ? ['light', 'dark'] : ['light']) {
    const w = WORDS[lang];
    const id = (name) => `${lang}-${theme}-${name}`;
    const page = await start(lang, theme, { width: 390, height: 844 });
    await shot(page, id('phone-1-files-empty'));
    await open(page, lang);
    await shot(page, id('phone-3-reader'));
    await page.locator('[data-page-number="1"]').tap({ position: { x: 20, y: 60 } });
    await page.getByTestId('page-chip').waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
    await shot(page, id('phone-4-reader-no-bars'));
    await page.locator('[data-page-number="1"]').tap({ position: { x: 20, y: 60 } });
    await page.getByTestId('page-chip').waitFor();
    await drawBox(page, lang);
    await shot(page, id('phone-5-editing-mark'));
    await button(page, w.done).click();
    await button(page, w.more).click();
    await page.getByRole('dialog').waitFor();
    await shot(page, id('phone-6-sheet-more'));
    await button(page, w.close).click();
    await button(page, w.tools).click();
    await button(page, w.watermark).click();
    await page
      .getByRole('dialog')
      .last()
      .getByRole('button', { name: lang === 'ar' ? 'سري للغاية' : 'CONFIDENTIAL' })
      .click();
    await shot(page, id('phone-7-sheet-watermark'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await button(page, w.pages).click();
    await button(page, w.select).click();
    await page.getByRole('button', { name: lang === 'ar' ? 'صفحة 2' : 'Page 2', exact: true }).click();
    await page.waitForTimeout(600);
    await shot(page, id('phone-8-pages'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await button(page, w.back).click();
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.waitForTimeout(1600); // the recent entry and its picture are written a moment after a change
    await shot(page, id('phone-2-files-recent'));
    await page.context().close();

    for (const [name, size] of [
      ['tablet-upright', { width: 768, height: 1024 }],
      ['tablet-sideways', { width: 1280, height: 800 }],
      ['phone-sideways', { width: 844, height: 390 }],
    ]) {
      const wide = await start(lang, theme, size);
      await open(wide, lang);
      await shot(wide, id(`${name}-reader`));
      await button(wide, w.tools).click();
      await button(wide, w.watermark).click();
      await wide.waitForTimeout(400);
      await shot(wide, id(`${name}-sheet`));
      await wide.keyboard.press('Escape');
      await wide.keyboard.press('Escape');
      await drawBox(wide, lang);
      await shot(wide, id(`${name}-editing`));
      await wide.context().close();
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
