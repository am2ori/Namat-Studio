/** What the stores refuse is not in the build of the phone apps: names of other systems, "desktop suite". */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const BANNED =
  /Windows|Android|iPhone|iPad|macOS|Linux|desktop suite|ويندوز|أندرويد|آيفون|سطح المكتب|سطح مكتب/gi;
/** Code and licence texts of others, not words the app says: the store gate judges those on the finished packages. */
const OF_OTHERS = /^(vendor-(pdfjs|pdflib|react|icons)|Licences)-/;

test('no words about other systems in our own part of the build', () => {
  const dir = path.resolve(import.meta.dirname, '../../dist-mobile');
  const assets = fs
    .readdirSync(path.join(dir, 'assets'))
    .filter((f) => f.endsWith('.js') && !OF_OTHERS.test(f));
  expect(assets.length).toBeGreaterThan(5);
  const found = [path.join(dir, 'index.html'), ...assets.map((f) => path.join(dir, 'assets', f))].flatMap(
    (file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(BANNED)].map(
        (m) => `${path.basename(file)}: ${m.input.slice(Math.max(0, m.index - 30), m.index + 40)}`
      )
  );
  expect(found).toEqual([]);
});
