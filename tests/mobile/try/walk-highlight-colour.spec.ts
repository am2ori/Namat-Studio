// A highlight whose colour is changed stays a highlight one can read through: the next of the highlight colours.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { drawn, expect, inArea, marks, openSample, phoneOf, start, test, touch } from '../helpers';

test('Change colour on a highlight gives another highlight colour', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Comment').click();
  await button('Highlight').click();
  const finger = await touch(page);
  await finger.drag(await inArea(page, 0.2, 0.3), await inArea(page, 0.8, 0.3));
  await button('Select').click();
  const box = (await marks(page).boundingBox())!;
  await finger.send('touchStart', [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }]);
  await finger.send('touchEnd', []);
  await button('Change colour').click();
  await button('Done').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const doc = await PDFDocument.load(phoneOf(page).saved[0].bytes);
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  const mark = annots.lookup(annots.size() - 1, PDFDict);
  const colour = mark
    .lookup(PDFName.of('C'), PDFArray)
    .asArray()
    .map((n) => Math.round((n as PDFNumber).asNumber() * 255));
  const hex = '#' + colour.map((v) => v.toString(16).padStart(2, '0')).join('');
  expect(['#4ade80', '#f472b6', '#38bdf8']).toContain(hex);
});
