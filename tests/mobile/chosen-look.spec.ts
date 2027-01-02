/** "Light" or "Dark" pressed is a choice, also where the device shows that look already. */
import type { Page } from '@playwright/test';
import { expect, LANGS, start, test } from './helpers';

const dark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));

async function startAgain(page: Page, scheme: 'light' | 'dark') {
  await page.emulateMedia({ colorScheme: scheme });
  await page.reload();
  await page.getByRole('heading', { level: 1 }).first().waitFor();
}

for (const lang of LANGS) {
  for (const [device, other, name] of [
    ['dark', 'light', /^(Dark|داكن)$/],
    ['light', 'dark', /^(Light|فاتح)$/],
  ] as const) {
    test(`the ${device} look pressed on a ${device} device stays on a ${other} one (${lang})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: device });
      await start(page, lang);
      await page.getByRole('button', { name: /^(Settings|الإعدادات)$/ }).click();
      await page.getByRole('button', { name }).click();
      await startAgain(page, other);
      await expect.poll(() => dark(page)).toBe(device === 'dark');
      // The app kept it too: the page's storage may not have reached the disk.
      await page.evaluate(() => localStorage.removeItem('namat_mobile_theme'));
      await startAgain(page, other);
      await expect.poll(() => dark(page)).toBe(device === 'dark');
    });

    test(`without a press the app takes the device's look at its start, ${device} then ${other} (${lang})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: device });
      await start(page, lang);
      expect(await dark(page)).toBe(device === 'dark');
      await page.getByRole('button', { name: /^(Settings|الإعدادات)$/ }).click();
      await startAgain(page, other);
      await expect.poll(() => dark(page)).toBe(other === 'dark');
    });
  }
}
