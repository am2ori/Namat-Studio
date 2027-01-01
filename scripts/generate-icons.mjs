// Generates every platform icon from the single master icon `public/icon.svg`:
//  - desktop-host/app.ico   (Windows .exe icon + PDF file-association icon, 16..256px)
//  - public/icon-192.png, public/icon-512.png            (PWA / Android / Chrome / Edge)
//  - public/icon-maskable-512.png                        (Android adaptive icon)
//  - public/apple-touch-icon.png (180px)                 (iPhone / iPad / macOS Safari)
//  - public/favicon.ico                                  (legacy browsers)
//  - mobile/android/.../mipmap-xxxhdpi/ic_launcher_*.png (Android launcher: colour and one-colour layers)
// Run with: node scripts/generate-icons.mjs
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const masterSvg = readFileSync(resolve(root, 'public/icon.svg'), 'utf8');

// Full-bleed square variant (safe-zone padded) for maskable / Apple icons
const innerContent = masterSvg
  .replace(/<svg[^>]*>/, '')
  .replace('</svg>', '')
  .replace(/<rect[^>]*id="icon-bg"[^>]*\/>/, '')
  .replace(/<rect[^>]*id="icon-frame"[^>]*\/>/, '');
const squareSvg = (contentScale) => {
  const offset = (128 - 128 * contentScale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">
  <rect width="128" height="128" fill="#111318"/>
  <g transform="translate(${offset} ${offset}) scale(${contentScale})">${innerContent}</g>
</svg>`;
};

function renderPng(svg, size) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: size }, background: 'rgba(0,0,0,0)' });
  const img = r.render();
  return { png: img.asPng(), rgba: img.pixels, width: img.width, height: img.height };
}

// Classic BMP/DIB icon entry (max compatibility with csc.exe /win32icon and Explorer)
function dibEntry({ rgba, width, height }) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(height * 2, 8); // XOR + AND masks
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  const xor = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4; // bottom-up
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = (y * width + x) * 4;
      xor[d] = rgba[s + 2];
      xor[d + 1] = rgba[s + 1];
      xor[d + 2] = rgba[s];
      xor[d + 3] = rgba[s + 3];
    }
  }
  const andRowBytes = Math.ceil(width / 32) * 4;
  const andMask = Buffer.alloc(andRowBytes * height); // all 0 => use alpha channel
  header.writeUInt32LE(xor.length + andMask.length, 20);
  return Buffer.concat([header, xor, andMask]);
}

function buildIco(svg, sizes) {
  const images = sizes.map((size) => {
    const r = renderPng(svg, size);
    return { size, data: size >= 256 ? Buffer.from(r.png) : dibEntry(r) };
  });
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach((img, i) => {
    const o = i * 16;
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, o);
    dir.writeUInt8(img.size >= 256 ? 0 : img.size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(img.data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += img.data.length;
  });
  return Buffer.concat([header, dir, ...images.map((i) => i.data)]);
}

// Apple Retina .icns container (PNG-compressed entries supported by macOS 10.7+ & Tauri bundler)
function buildIcns(svg) {
  const entries = [
    ['icp4', 16],
    ['icp5', 32],
    ['icp6', 64],
    ['ic07', 128],
    ['ic08', 256],
    ['ic09', 512],
    ['ic10', 1024],
  ].map(([type, size]) => {
    const png = Buffer.from(renderPng(svg, size).png);
    const chunk = Buffer.alloc(8 + png.length);
    chunk.write(type, 0, 4, 'ascii');
    chunk.writeUInt32BE(8 + png.length, 4);
    png.copy(chunk, 8);
    return chunk;
  });
  const totalLen = 8 + entries.reduce((sum, c) => sum + c.length, 0);
  const header = Buffer.alloc(8);
  header.write('icns', 0, 4, 'ascii');
  header.writeUInt32BE(totalLen, 4);
  return Buffer.concat([header, ...entries]);
}

const out = (p, buf) => {
  const full = resolve(root, p);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, buf);
  console.log('  ✓', p, `(${buf.length} bytes)`);
};

console.log('Generating Namat Studio (ستوديو نمط) icons from public/icon.svg ...');
const fullIco = buildIco(masterSvg, [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]);
out('desktop-host/app.ico', fullIco);
out('public/favicon.ico', buildIco(masterSvg, [16, 32, 48]));
out('public/icon-192.png', Buffer.from(renderPng(masterSvg, 192).png));
out('public/icon-512.png', Buffer.from(renderPng(masterSvg, 512).png));
out('public/icon-maskable-512.png', Buffer.from(renderPng(squareSvg(0.78), 512).png));
out('public/apple-touch-icon.png', Buffer.from(renderPng(squareSvg(0.86), 180).png));
// Tauri v2 native desktop app icons (Windows / macOS / Linux)
out('src-tauri/icons/32x32.png', Buffer.from(renderPng(masterSvg, 32).png));
out('src-tauri/icons/128x128.png', Buffer.from(renderPng(masterSvg, 128).png));
out('src-tauri/icons/128x128@2x.png', Buffer.from(renderPng(masterSvg, 256).png));
out('src-tauri/icons/icon.png', Buffer.from(renderPng(masterSvg, 512).png));
out('src-tauri/icons/icon.ico', fullIco);
out('src-tauri/icons/icon.icns', buildIcns(masterSvg));
// Android's adaptive icon: the mark alone, inside the part every launcher shows. The monochrome layer is the same
// shapes in one colour with their own opacities: themed icons take only that from it and tint it themselves.
const layerSvg = (content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">
  <g transform="translate(21.76 21.76) scale(0.66)">${content}</g>
</svg>`;
const oneColour = innerContent
  .replace(/<defs>[\s\S]*?<\/defs>/, '')
  .replace(/fill="(url\([^)]*\)|#[0-9A-Fa-f]{6})"/g, 'fill="#FFFFFF"');
const res = 'mobile/android/app/src/main/res/mipmap-xxxhdpi';
out(`${res}/ic_launcher_foreground.png`, Buffer.from(renderPng(layerSvg(innerContent), 432).png));
out(`${res}/ic_launcher_monochrome.png`, Buffer.from(renderPng(layerSvg(oneColour), 432).png));
console.log('Done.');
