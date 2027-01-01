// On a page as narrow as a till receipt (80 mm) the title of a new note lies inside the note.
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, inArea, marks, openFiles, start, test, touch } from '../helpers';

test('the title of a note on a narrow page is not cut at the top', async ({ page }) => {
  await start(page, 'en');
  const doc = await PDFDocument.create();
  doc.addPage([226, 500]);
  await openFiles(page, 'en', [{ name: 'receipt.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Comment').click();
  await button('Note').click();
  const finger = await touch(page);
  await finger.send('touchStart', [await inArea(page, 0.4, 0.3)]);
  await finger.send('touchEnd', []);
  await page.getByRole('dialog').locator('textarea').fill('Paid 12');
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).click();
  const note = (await marks(page).first().boundingBox())!;
  const title = (await marks(page).first().getByText('Important Note').boundingBox())!;
  expect(title.y).toBeGreaterThanOrEqual(note.y);
});
