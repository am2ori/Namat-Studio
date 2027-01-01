// Renders the app icon from public/icon.svg in its three looks (iOS 18 and newer):
//  - the ordinary one: full square, no transparency, as App Store Connect demands;
//  - dark: the mark alone on nothing, so that the system puts its own dark ground behind it;
//  - tinted: the mark in greys on black, which the system colours as the person chose.
import { Resvg } from '../../../node_modules/@resvg/resvg-js/index.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(here, '../../../public/icon.svg'), 'utf8');
const inner = source
  .replace(/<svg[^>]*>/, '')
  .replace('</svg>', '')
  .replace(/<rect[^>]*id="icon-(bg|frame)"[^>]*\/>/g, '');
const size = 1024;

/** The mark on `ground` (null: on nothing), as RGBA with straight alpha. */
function render(ground) {
  const behind = ground ? `<rect width="128" height="128" fill="${ground}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none">${behind}<g transform="translate(6.4 6.4) scale(0.9)">${inner}</g></svg>`;
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
  const pixels = Buffer.from(image.pixels); // a copy on every read, so taken once
  for (let at = 0; at < pixels.length; at += 4) {
    const alpha = pixels[at + 3];
    if (alpha === 0 || alpha === 255) continue;
    for (let c = 0; c < 3; c++) pixels[at + c] = Math.min(255, Math.round((pixels[at + c] * 255) / alpha));
  }
  return pixels;
}

const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};

/** 8 bits; `channels` 3 leaves the alpha out, 4 keeps it. */
function write(name, pixels, channels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((size * channels + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4;
      pixels.copy(rows, y * (size * channels + 1) + 1 + x * channels, from, from + channels);
    }
  }
  writeFileSync(
    resolve(here, '../App/App/Assets.xcassets/AppIcon.appiconset', name),
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}

write('AppIcon-512@2x.png', render('#111318'), 3);
write('AppIcon-dark.png', render(null), 4);

const tinted = render('#000000');
for (let at = 0; at < tinted.length; at += 4) {
  const grey = Math.round(0.2126 * tinted[at] + 0.7152 * tinted[at + 1] + 0.0722 * tinted[at + 2]);
  tinted.fill(grey, at, at + 3);
}
write('AppIcon-tinted.png', tinted, 3);
