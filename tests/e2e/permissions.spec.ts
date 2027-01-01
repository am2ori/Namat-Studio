/** A file with a password keeps what it allowed when it is saved, and our own protected copy allows everything. */
import { PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';
import { installFakeSavePicker, readSaves } from './helpers';

async function locked(permissions: Parameters<PDFDocument['encrypt']>[0]['permissions']) {
  const doc = await PDFDocument.create();
  doc.addPage([400, 500]);
  doc.encrypt({ userPassword: 'open-me', ownerPassword: 'the-owner', permissions });
  return Buffer.from(await doc.save());
}

const permissionsOf = async (bytes: Uint8Array) => {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const encrypt = doc.context.lookup(doc.context.trailerInfo.Encrypt, PDFDict);
  return encrypt.lookup(PDFName.of('P'), PDFNumber).asNumber();
};

async function rotateAndSave(page: Page, bytes: Buffer) {
  await installFakeSavePicker(page);
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'locked.pdf',
    mimeType: 'application/pdf',
    buffer: bytes,
  });
  await page.getByTestId('password-input').fill('open-me');
  await page.getByTestId('password-submit').click();
  await page.locator('[data-page-number="1"] canvas').first().waitFor();
  await page.getByRole('button', { name: 'تدوير' }).first().click();
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(1);
  return (await readSaves(page))[0];
}

for (const [name, permissions] of [
  [
    'everything',
    {
      printing: 'highResolution',
      modifying: true,
      copying: true,
      annotating: true,
      fillingForms: true,
      contentAccessibility: true,
      documentAssembly: true,
    },
  ],
  ['printing in low quality only', { printing: 'lowResolution' }],
] as const) {
  test(`saving keeps what was allowed: ${name}`, async ({ page }) => {
    const bytes = await locked(permissions);
    const saved = await rotateAndSave(page, bytes);
    await expect(PDFDocument.load(saved)).rejects.toThrow('encrypted');
    expect(await permissionsOf(saved)).toBe(await permissionsOf(bytes));
  });
}
