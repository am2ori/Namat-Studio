/**
 * After two fingers have brought another page under them, the page number still names the page from before, until
 * somebody scrolls: "Rotate this page" then turns a page that is not on the screen.
 */
import { PDFDocument } from 'pdf-lib';
import { drawn, expect, inArea, openFiles, start, test, touch } from '../helpers';

test('the page number and "Rotate this page" follow the fingers', async ({ page }) => {
  const doc = await PDFDocument.create();
  for (let n = 1; n <= 4; n++) doc.addPage([595, 842]).drawText(`Page ${n}`, { x: 60, y: 760, size: 30 });
  await page.setViewportSize({ width: 360, height: 740 });
  await start(page, 'en');
  await openFiles(page, 'en', [{ name: 'four.pdf', bytes: Buffer.from(await doc.save()) }]);
  await drawn(page);
  await page.waitForTimeout(600);
  const fingers = await touch(page);
  const pinch = async (down: number, from: number, to: number) => {
    const at = await inArea(page, 0.5, down);
    const two = (apart: number) => [
      { x: at.x - apart, y: at.y, id: 1 },
      { x: at.x + apart, y: at.y, id: 2 },
    ];
    await fingers.send('touchStart', two(from));
    for (let i = 1; i <= 6; i++) await fingers.send('touchMove', two(from + ((to - from) * i) / 6));
    await fingers.send('touchEnd', []);
    await page.waitForTimeout(500);
  };
  await pinch(0.5, 150, 30);
  await pinch(0.75, 30, 150);
  await pinch(0.75, 30, 150);
  // Only page 2 is on the screen now.
  const seen = await page.getByTestId('reading-area').evaluate((area) => {
    const view = area.getBoundingClientRect();
    return [...area.querySelectorAll<HTMLElement>('[data-page-number]')]
      .filter((sheet) => {
        const box = sheet.getBoundingClientRect();
        return box.bottom > view.top && box.top < view.bottom;
      })
      .map((sheet) => sheet.dataset.pageNumber);
  });
  expect(seen).toEqual(['2']);
  await expect(page.getByTestId('page-chip')).toContainText('2 / 4');
});
