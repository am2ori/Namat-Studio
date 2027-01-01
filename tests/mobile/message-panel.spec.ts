/** A message never lies over the head of a panel. */
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { fullForm } from '../shared/forms';
import { drawn, expect, LANGS, openFiles, phoneOf, start, test, type Lang } from './helpers';

const SIZES = [
  { name: 'phone', width: 360, height: 640 },
  { name: 'tablet', width: 768, height: 1024 },
];
const FOUND = { ar: /تم اكتشاف حقلين|تم اكتشاف/, en: /Found \d+ form fields? to fill in/ };

const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();
const toast = (page: Page) => page.getByTestId('toast');
const told = (page: Page) => page.getByTestId('message-said');
/** What is told of a message that has to wait before it was ever seen. */
const toldWaiting = (page: Page) => page.getByTestId('message-waits');
/** How many live regions hold these words. */
const regions = (page: Page, words: RegExp) =>
  page.locator('[role="status"], [role="alert"], [aria-live]').filter({ hasText: words }).count();
const panel = (page: Page) => page.getByRole('dialog').last();
const close = (page: Page) =>
  panel(page)
    .getByRole('button', { name: /^(Close|إغلاق)$/ })
    .click();

// A panel that is tall enough to reach where the message stands: "More", or any with large letters.
async function openForm(page: Page, lang: Lang) {
  await start(page, lang);
  await openFiles(page, lang, [{ name: 'form.pdf', bytes: await fullForm() }]);
  await drawn(page);
}

/** The message, where it is to be seen, is off the head of the open panel. */
async function offTheHead(page: Page) {
  await expect(toast(page)).toBeVisible();
  await expect
    .poll(async () => {
      const message = (await toast(page).boundingBox())!;
      const head = (await panel(page).locator('> div').first().boundingBox())!;
      const apartAcross = message.x + message.width <= head.x || head.x + head.width <= message.x;
      return apartAcross || message.y + message.height <= head.y || head.y + head.height <= message.y;
    })
    .toBe(true);
}

for (const lang of LANGS) {
  for (const size of SIZES) {
    const beside = size.name === 'tablet';

    test(`a message that stands when a panel opens waits for it to close (${size.name}, ${lang})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await openForm(page, lang);
      await expect(toast(page)).toContainText(FOUND[lang]);
      await expect(told(page)).toContainText(FOUND[lang]);
      await press(page, /^(More|المزيد)$/);
      await expect(panel(page)).toBeVisible();
      if (beside) return offTheHead(page); // nothing is covered there
      await expect(toast(page)).toHaveCount(0);
      await close(page);
      // It has its time now, and a screen reader, which heard it, is not told it twice.
      await expect(toast(page)).toContainText(FOUND[lang]);
      expect(await regions(page, FOUND[lang])).toBe(0);
    });

    test(`a message that comes by itself waits too (${size.name}, ${lang})`, async ({ page }) => {
      await page.setViewportSize(size);
      await start(page, lang, 1.5);
      await press(page, /^(Settings|الإعدادات)$/);
      await expect(panel(page)).toBeVisible();
      await phoneOf(page).send([{ name: 'form.pdf', bytes: await fullForm() }]);
      if (beside) {
        await expect(told(page)).toContainText(FOUND[lang]);
        return offTheHead(page);
      }
      // Told at once, by one region, though it is not seen yet.
      await expect(toldWaiting(page)).toContainText(FOUND[lang]);
      expect(await regions(page, FOUND[lang])).toBe(1);
      await expect(panel(page)).toBeVisible();
      await expect(toast(page)).toHaveCount(0);
      await close(page);
      await expect(toast(page)).toContainText(FOUND[lang]);
      expect(await regions(page, FOUND[lang])).toBe(0);
    });

    // Only a panel from the bottom makes a message wait.
    if (!beside) {
      test(`a message of a document closed meanwhile is dropped (${size.name}, ${lang})`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        await start(page, lang, 1.5);
        // Enough documents for their panel to reach the top.
        const blank = await PDFDocument.create();
        blank.addPage([300, 300]);
        const bytes = Buffer.from(await blank.save());
        await openFiles(
          page,
          lang,
          [1, 2, 3, 4, 5].map((n) => ({ name: `${n}.pdf`, bytes }))
        );
        await expect(page.getByTestId('document-count')).toContainText('5');
        await openFiles(page, lang, [{ name: 'form.pdf', bytes: await fullForm() }]);
        await expect(toast(page)).toContainText(FOUND[lang]);
        await page.getByRole('heading', { level: 1 }).getByRole('button').click();
        await panel(page)
          .getByRole('button', { name: /^(Close|إغلاق) .*form/ })
          .click();
        await expect(page.getByTestId('document-count')).toContainText('5');
        await close(page);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await toast(page).count()).toBe(0);
        // Nothing waits: the next panel opened and closed brings nothing.
        await press(page, /^(More|المزيد)$/);
        await close(page);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await toast(page).count()).toBe(0);
      });
    }

    test(`a fault told inside a panel covers neither its head nor the button pressed (${size.name}, ${lang})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await openForm(page, lang);
      await press(page, /^(Tools|أدوات)$/);
      await press(page, /^(Extract pages|استخراج صفحات)/);
      await panel(page).getByRole('textbox').fill('99');
      const button = panel(page).getByRole('button', {
        name: /^(Extract into a new file|استخراج إلى ملف جديد)/,
      });
      await button.click();
      await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
      await expect(told(page)).toHaveAttribute('role', 'alert');
      await offTheHead(page);
      const [message, pressed] = [(await toast(page).boundingBox())!, (await button.boundingBox())!];
      const apartAcross = message.x + message.width <= pressed.x || pressed.x + pressed.width <= message.x;
      expect(
        apartAcross || message.y + message.height <= pressed.y || pressed.y + pressed.height <= message.y,
        JSON.stringify({ message, pressed })
      ).toBe(true);
    });
  }
}
