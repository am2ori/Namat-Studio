// "Page as picture" in the Arabic interface does not put an English word into the file's name.
import { drawn, expect, openSample, phoneOf, start, test } from '../helpers';

test('the picture of a page is named in the language of the interface', async ({ page, samples }) => {
  await start(page, 'ar');
  await openSample(page, 'ar', samples);
  await drawn(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('أدوات').click();
  await button('تصدير').click();
  await button('الصفحة كصورة').click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  expect(phoneOf(page).saved[0].name).not.toMatch(/-page-\d/);
});
