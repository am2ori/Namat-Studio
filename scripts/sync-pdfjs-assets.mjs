// Syncs PDF.js CMap and Standard Font assets from node_modules/pdfjs-dist
// into public/pdfjs/ so offline & CJK/Arabic PDF rendering works out of the box
// without committing third-party binary font/cmap assets into Git.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pdfjsPkgDir = resolve(root, 'node_modules/pdfjs-dist');
const pdfjsPkgJson = resolve(pdfjsPkgDir, 'package.json');

if (!existsSync(pdfjsPkgJson)) {
  console.warn('[sync-pdfjs-assets] pdfjs-dist not installed yet; skipping.');
  process.exit(0);
}

const { version } = JSON.parse(readFileSync(pdfjsPkgJson, 'utf8'));
const targetRoot = resolve(root, 'public/pdfjs');
const markerPath = resolve(targetRoot, '.pdfjs-version');
const cmapsDst = resolve(targetRoot, 'cmaps');
const fontsDst = resolve(targetRoot, 'standard_fonts');

const alreadySynced =
  existsSync(markerPath) &&
  existsSync(cmapsDst) &&
  existsSync(fontsDst) &&
  readFileSync(markerPath, 'utf8').trim() === version;

if (alreadySynced) {
  process.exit(0);
}

mkdirSync(targetRoot, { recursive: true });
cpSync(resolve(pdfjsPkgDir, 'cmaps'), cmapsDst, { recursive: true, force: true });
cpSync(resolve(pdfjsPkgDir, 'standard_fonts'), fontsDst, { recursive: true, force: true });
writeFileSync(markerPath, `${version}\n`, 'utf8');

console.log(`[sync-pdfjs-assets] Synced pdfjs-dist@${version} cmaps & standard_fonts to public/pdfjs/`);
