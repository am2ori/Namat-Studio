// Generates deterministic small PDF fixtures under tests/fixtures/ for unit and e2e tests.
// Run with: node scripts/generate-fixtures.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'tests/fixtures');
mkdirSync(outDir, { recursive: true });

async function buildRotatedFixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const angle of [0, 90, 180, 270]) {
    const page = doc.addPage([400, 300]);
    page.drawText(`Rotated ${angle} deg`, { x: 40, y: 150, size: 18, font });
    page.setRotation(degrees(angle));
  }
  return await doc.save();
}

async function buildMultiPageFixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 5; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Namat Studio Fixture - Page ${i}`, { x: 60, y: 760, size: 20, font });
  }
  return await doc.save();
}

async function buildPasswordProtectedFixture() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText('Secret Namat Page One', { x: 60, y: 760, size: 18, font });
  doc.addPage([595, 842]).drawText('Secret Namat Page Two', { x: 60, y: 760, size: 18, font });
  doc.encrypt({ userPassword: 'namat123', ownerPassword: 'owner123' });
  return await doc.save();
}

writeFileSync(resolve(outDir, 'rotated-pages.pdf'), await buildRotatedFixture());
writeFileSync(resolve(outDir, 'multi-page.pdf'), await buildMultiPageFixture());
writeFileSync(resolve(outDir, 'password-protected.pdf'), await buildPasswordProtectedFixture());
console.log(
  'Generated tests/fixtures/rotated-pages.pdf, multi-page.pdf, and password-protected.pdf (password: namat123)'
);
