// The two pictures of Google's store page that are not taken of the app: the icon (512 × 512) and the feature graphic
// (1024 × 500) in both languages. Built from the project's own icon, its colours and its open font, and written to
// `graphics/`. Nothing in them is transparent, there is no device and no writing but the name.
//
//   node mobile/store-pictures/graphics.mjs
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const root = resolve(import.meta.dirname, '../..');
const OUT = resolve(import.meta.dirname, 'graphics');

// The mark without the rounded ground and its frame, as scripts/generate-icons.mjs takes it.
const mark = readFileSync(resolve(root, 'docs/brand/namat-studio/namat-pdf.svg'), 'utf8')
  .replace(/<svg[^>]*>/, '')
  .replace('</svg>', '')
  .replace(/<rect[^>]*id="icon-bg"[^>]*\/>/, '')
  .replace(/<rect[^>]*id="icon-frame"[^>]*\/>/, '');
// The three bars alone: beside the name, the word in the mark would say it twice.
const bars = mark.replace(/<path[^>]*id="namat-wordmark"[^>]*\/>/, '');
const svg = (inner, view, size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" ${size} fill="none">${inner}</svg>`;

/** A full square: the store rounds the corners and adds the shadow itself. */
const icon = () =>
  new Resvg(svg(`<rect width="128" height="128" fill="#111318"/>${mark}`, '0 0 128 128', ''), {
    fitTo: { mode: 'width', value: 512 },
  })
    .render()
    .asPng();

const font = (subset) => {
  const file = require.resolve(`@fontsource/tajawal/files/tajawal-${subset}-800-normal.woff2`);
  return `@font-face{font-family:T;font-weight:800;src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')})}`;
};
const NAME = { ar: 'نمط PDF', en: 'Namat PDF' };

/** A page with a marked line and a signature: what the app is for, without a word. */
function sheet(lang) {
  const rtl = lang === 'ar';
  const line = (y, width, fill = '#d5d2ca') =>
    `<rect x="${rtl ? 296 - width : 44}" y="${y}" width="${width}" height="12" rx="6" fill="${fill}"/>`;
  return svg(
    `<rect width="340" height="440" rx="16" fill="#FAF9F6"/>
     ${line(48, 170, '#111318')}${line(76, 60, '#E11D48')}
     ${line(120, 252)}${line(148, 230)}
     <rect x="${rtl ? 76 : 36}" y="170" width="228" height="26" rx="8" fill="#FDE68A"/>
     ${line(177, 212, '#a8a49a')}${line(208, 244)}${line(236, 190)}
     <path transform="translate(${rtl ? 150 : 44} 272)" d="M4 44C18 8 32 2 32 20S18 56 38 42S56 12 66 22S60 50 76 40S96 24 104 36S118 46 140 22M24 58C60 50 100 52 138 46" stroke="#1d3a8a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
     <rect x="${rtl ? 126 : 44}" y="344" width="170" height="3" fill="#111318"/>`,
    '0 0 340 440',
    'width="309" height="400"'
  );
}

const featureHtml = (lang) => `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
<meta charset="utf-8"><style>${font('arabic')}${font('latin')}
  body{margin:0;width:1024px;height:500px;overflow:hidden;background:#111318;position:relative;font-family:T}
  .name{position:absolute;inset-inline-start:84px;top:0;height:500px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:34px}
    h1{margin:0;color:#fff;font-size:88px;line-height:1.2;font-weight:800;white-space:nowrap}
  .sheet{position:absolute;inset-inline-end:104px;top:38px;transform:rotate(${lang === 'ar' ? 5 : -5}deg);filter:drop-shadow(0 18px 40px rgba(0,0,0,.55))}
</style><body>
<div class="name">${svg(bars, '22 26 84 26', 'width="252" height="78"')}<h1><bdi>${NAME[lang]}</bdi></h1></div>
<div class="sheet">${sheet(lang)}</div>`;

const browser = await chromium.launch();
mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'icon-512.png'), icon());
for (const lang of ['ar', 'en']) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
  await page.setContent(featureHtml(lang));
  await page.evaluate(() => document.fonts.ready);
  const png = await page.screenshot();
  // The store takes no picture with a channel for transparency; byte 25 of a PNG says which channels it has.
  if (png[25] !== 2) throw new Error(`The feature graphic has colour type ${png[25]}, not plain colour`);
  writeFileSync(resolve(OUT, `feature-${lang}.png`), png);
  await page.close();
}
await browser.close();
