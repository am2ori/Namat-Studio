// A highlight drawn across the page looks the same in poppler as the stroke on the page: no oval added around it.
// poppler makes an appearance of its own for an annotation whose own one it cannot use. Needs pdftoppm.
import { execFileSync } from 'node:child_process';
import { drawn, expect, inArea, openSample, phoneOf, start, test, touch } from '../helpers';
import { onDisk } from './tools';

test('a slanting highlight is not turned into an oval by another reader', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Comment').click();
  await button('Highlight').click();
  const finger = await touch(page);
  await finger.drag(await inArea(page, 0.3, 0.2), await inArea(page, 0.8, 0.32));
  await button('Done').click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const file = onDisk(phoneOf(page).saved[0].bytes);
  const picture = (...more: string[]) =>
    execFileSync('pdftoppm', ['-r', '50', '-f', '1', '-l', '1', ...more, file]);
  expect(picture().equals(picture('-hide-annotations'))).toBe(true);
});
