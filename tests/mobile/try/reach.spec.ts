/** For someone who does not see well or uses a screen reader. */
import type { Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, start, test } from '../helpers';

async function begin(page: Page, lang: 'ar' | 'en', scale = 1, form = false) {
  const doc = await PDFDocument.create();
  const sheet = doc.addPage([595, 842]);
  sheet.drawText('.', { x: 1, y: 1, font: await doc.embedFont(StandardFonts.Helvetica) });
  if (form) {
    const plan = doc.getForm().createRadioGroup('plan');
    plan.addOptionToPage('monthly', sheet, { x: 100, y: 600, width: 20, height: 20 });
    plan.addOptionToPage('yearly', sheet, { x: 160, y: 600, width: 20, height: 20 });
  }
  await start(page, lang, scale, { waiting: [{ name: 'doc.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
}

test('a mark on the page can be reached by keyboard and screen reader, by an Arabic name in Arabic', async ({
  page,
}) => {
  await begin(page, 'ar');
  await page.getByRole('button', { name: 'توقيع وتعبئة', exact: true }).click();
  await page.getByRole('button', { name: 'ختم', exact: true }).click();
  await page
    .getByRole('button', { name: /APPROVED/ })
    .first()
    .click();
  const mark = page.locator('[data-testid="reading-area"] [data-annotation-id]');
  await expect(mark).toHaveAttribute('tabindex', '0');
  await expect(mark).toHaveAccessibleName(/[\u0600-\u06FF]/);
});

test('the choices of a form do not all have the same name', async ({ page }) => {
  await begin(page, 'en', 1, true);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Form fields', exact: true }).click();
  const choices = page.getByRole('dialog').last().getByRole('switch', { name: /plan/ });
  await expect(choices).toHaveCount(2);
  const names = await choices.evaluateAll((all) =>
    all.map((e) => e.getAttribute('aria-label') ?? e.closest('label')?.textContent ?? e.textContent)
  );
  expect(new Set(names).size).toBe(2);
});

test('large text on a phone on its side: no word of a tool lies over another', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await begin(page, 'en', 2);
  await page.getByRole('button', { name: 'Fill & sign', exact: true }).click();
  const over = await page.getByRole('toolbar', { name: 'Editing tools' }).evaluate((bar) => {
    const words = [...bar.querySelectorAll('button span')]
      .filter((e) => !e.children.length && e.textContent!.trim())
      .map((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return { word: e.textContent, box: range.getBoundingClientRect() };
      })
      .filter((w) => w.box.width > 1);
    return words.flatMap((a, i) =>
      words
        .slice(i + 1)
        .filter(
          (b) =>
            a.box.left < b.box.right - 1 &&
            b.box.left < a.box.right - 1 &&
            a.box.top < b.box.bottom - 1 &&
            b.box.top < a.box.bottom - 1
        )
        .map((b) => `${a.word} / ${b.word}`)
    );
  });
  expect(over).toEqual([]);
});
