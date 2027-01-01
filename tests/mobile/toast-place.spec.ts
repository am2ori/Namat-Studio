/** A message never lies over a panel that stands beside the page. */
import { fullForm } from '../shared/forms';
import { drawn, expect, LANGS, openFiles, start, test } from './helpers';

const TABLETS = [
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 844, height: 390 },
];

for (const lang of LANGS) {
  for (const viewport of TABLETS) {
    test(`the message stays off the open panel at ${viewport.width}x${viewport.height} (${lang})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await start(page, lang);
      await openFiles(page, lang, [{ name: 'form.pdf', bytes: await fullForm() }]);
      await drawn(page);
      await page.getByRole('button', { name: /^(Tools|أدوات)$/ }).click();
      const panel = page.getByRole('dialog');
      await expect(panel).toBeVisible();
      const toast = page.getByTestId('toast');
      await expect(toast).toBeVisible();
      const [message, sheet] = [await toast.boundingBox(), await panel.boundingBox()];
      const apart = message!.x + message!.width <= sheet!.x || sheet!.x + sheet!.width <= message!.x;
      expect(apart, JSON.stringify({ message, sheet })).toBe(true);
    });
  }
}
