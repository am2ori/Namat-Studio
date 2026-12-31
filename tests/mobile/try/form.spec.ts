/** A filled form, read by programs that are not this app. */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { textOf } from './tools';

async function form() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  page.drawText('Full name', { x: 50, y: 746, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  const fields = doc.getForm();
  fields.createTextField('name').addToPage(page, { x: 220, y: 740, width: 250, height: 24 });
  fields.createCheckBox('agree').addToPage(page, { x: 220, y: 700, width: 20, height: 20 });
  return Buffer.from(await doc.save());
}

for (const way of ['Save', 'Share'] as const) {
  test(`${way}: what was filled in is in the form for every reader`, async ({ page }) => {
    await start(page, 'en', 1, { waiting: [{ name: 'form.pdf', bytes: await form() }] });
    await drawn(page);
    await page.locator('[data-page-number="1"] input').fill('Sample Person');
    await page.locator('[data-page-number="1"] input').blur();
    await page
      .getByRole('button', { name: way === 'Save' ? /^Save/ : 'Share', exact: way !== 'Save' })
      .click();
    const out = () => (way === 'Save' ? phoneOf(page).saved : phoneOf(page).shared);
    await expect.poll(() => out().length).toBe(1);
    const { bytes } = out()[0];
    // What another program reads as the value, and what poppler draws and reads.
    const value = (await PDFDocument.load(bytes)).getForm().getTextField('name').getText();
    expect.soft(value).toBe('Sample Person');
    expect.soft(textOf(bytes)).toContain('Sample Person');
  });
}
