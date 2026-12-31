// Renders the app icon from public/icon.svg: full square, no transparency, as App Store Connect demands.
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
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" fill="none"><rect width="128" height="128" fill="#111318"/><g transform="translate(6.4 6.4) scale(0.9)">${inner}</g></svg>`;
const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
const { pixels } = image; // a copy on every read, so taken once

const chunk = (type, data) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB without alpha
const rows = Buffer.alloc((size * 3 + 1) * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    pixels.copy(rows, y * (size * 3 + 1) + 1 + x * 3, (y * size + x) * 4, (y * size + x) * 4 + 3);
  }
}
writeFileSync(
  resolve(here, '../App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'),
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
);
