// In the English interface, page numbers switched on do not write Arabic words onto the pages.
import { drawn, expect, openSample, start, test } from '../helpers';

test('page numbers switched on in English carry no Arabic words', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples);
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Tools').click();
  await button('Page numbers').click();
  await page.getByRole('dialog').last().getByRole('switch', { name: 'Page numbers' }).click();
  await expect(page.getByTestId('reading-area')).not.toContainText('صفحة');
});
