/** A drawing is still on the pad after "Type name" and back to "Draw", and can be placed and cleared. */
import { drawn, expect, openSample, start, test, touch } from '../helpers';

test('the drawing can still be placed after another way was looked at', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await drawn(page);
  await page.getByRole('button', { name: 'Fill & sign' }).click();
  await page.getByRole('button', { name: 'Signature' }).click();
  const pad = page.getByRole('img', { name: 'Draw your signature here' });
  const box = (await pad.boundingBox())!;
  const finger = await touch(page);
  await finger.drag({ x: box.x + 40, y: box.y + 60 }, { x: box.x + 200, y: box.y + 40 });
  const place = page.getByRole('button', { name: 'Place signature on the page' });
  await expect(place).toBeEnabled();
  await page.getByRole('dialog').getByText('Type name').click();
  await page.getByRole('dialog').getByText('Draw', { exact: true }).click();
  await page.waitForTimeout(500); // the button is enabled for a moment before it is switched off
  await expect(place).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Clear drawing' })).toBeEnabled();
});
