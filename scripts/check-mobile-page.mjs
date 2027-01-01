#!/usr/bin/env node
// Looks through the built page of the phone apps (`dist-mobile/`, or the folder given) for what must not be in it:
//  - any <input type="file">, however it is written: files and pictures come through the native part only;
//  - words that do not belong there: other systems, "desktop", updating itself, a service worker, the author.
// Fails with the file and the place. Run after `npm run build:mobile`.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'acorn';

const dist = process.argv[2] ?? 'dist-mobile';

/** Code and licence texts of others: searched for file inputs, not for words. The store gate judges their words. */
const OF_OTHERS =
  /(^|\/)(vendor-(pdfjs|pdflib|react|icons)|Licences|pdf\.worker(\.min)?)-[\w-]+\.m?js$|^pdfjs\//;

const FILE_INPUT = [
  /type\s*=\s*["']?file\b/gi, // HTML
  /(?<![\w$.])["']?type["']?\s*:\s*["'`]file["'`]/g, // what JSX becomes
  /\.type\s*=\s*["'`]file["'`]/g,
  /setAttribute\(\s*["'`]type["'`]\s*,\s*["'`]file["'`]/g,
];

const WORDS = [
  ['another system', /\b(Windows|Android|iPhone|iPad|iOS|macOS|Linux)\b|ويندوز|أندرويد|آيفون|آيباد/],
  ['desktop', /\bdesktop\b|سطح (ال)?مكتب/i],
  // In sentences only: in code "update" is the name of many things that have nothing to do with the app's version.
  [
    'updating itself',
    /(\bupdates?\b[^\n]*\b(app|version|server|available|install))|(\b(app|new|software)\b[^\n]*\bupdates?\b)|تحديث التطبيق|التحديثات|خادم التحديث/i,
  ],
  ['service worker', /service[ -]?worker/i],
  ['the author', /Umar Ali|عمر علي|(?<!namat\.)umarali\.cc/i],
];

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && /\.(html|js|mjs|json)$/.test(f.name))
  .map((f) => join(f.parentPath, f.name));
if (!files.some((f) => f.endsWith('index.html'))) {
  console.error(`No index.html in ${dist}: did the build run?`);
  process.exit(2);
}

// The one place where the apps name their publisher: what this build was given for "About" (publisher.json).
const given = files.some((f) => relative(dist, f) === 'publisher.json')
  ? Object.values(JSON.parse(readFileSync(join(dist, 'publisher.json'), 'utf8'))).filter(Boolean)
  : [];
const withoutGiven = (piece) => given.reduce((rest, value) => rest.replaceAll(value, ''), piece);

const faults = [];

// Rules for scrollbars make the web views of phones draw bars that stay and take room. Hiding one is not that.
const SCROLLBAR_RULES = [
  /::-webkit-scrollbar[^{}]*\{(?!\s*display:\s*none;?\s*\})/g,
  /scrollbar-width:\s*(?!none)[a-z]+/g,
  /scrollbar-color:/g,
];
const styles = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name.endsWith('.css'))
  .map((f) => join(f.parentPath, f.name));
if (styles.length === 0) faults.push('no style sheet was found to look into');
for (const file of styles) {
  const text = readFileSync(file, 'utf8');
  for (const pattern of SCROLLBAR_RULES)
    for (const m of text.matchAll(pattern))
      faults.push(
        `${relative(dist, file)}: a rule for scrollbars: …${text.slice(Math.max(0, m.index - 40), m.index + 60)}…`
      );
}

const around = (text, at) => text.slice(Math.max(0, at - 50), at + 50).replace(/\s+/g, ' ');

/** The strings a script holds: what a person can be shown. */
function strings(code) {
  const found = [];
  const walk = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Literal' && typeof node.value === 'string') found.push(node.value);
    if (node.type === 'TemplateElement') found.push(node.value.cooked ?? node.value.raw);
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(walk);
      else if (child && typeof child === 'object') walk(child);
    }
  };
  walk(parse(code, { ecmaVersion: 'latest', sourceType: 'module' }));
  return found;
}

for (const file of files) {
  const name = relative(dist, file);
  const text = readFileSync(file, 'utf8');
  for (const pattern of FILE_INPUT)
    for (const m of text.matchAll(pattern)) faults.push(`${name}: file input: …${around(text, m.index)}…`);
  if (OF_OTHERS.test(name)) continue;
  if (name === 'publisher.json') continue;
  for (const piece of (/\.m?js$/.test(name) ? strings(text) : [text]).map(withoutGiven))
    for (const [what, pattern] of WORDS) {
      const m = pattern.exec(piece);
      if (m) faults.push(`${name}: ${what}: …${around(piece, m.index)}…`);
    }
}

if (faults.length) {
  console.error(
    `${faults.length} things that must not be in the page of the phone apps:\n${faults.join('\n')}`
  );
  process.exit(1);
}
console.log(`${files.length} files of ${dist}: no file input, none of the words.`);
