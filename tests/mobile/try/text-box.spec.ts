/** Words typed into a text box on a phone: all of them are on the page, broken into lines as in the saved file. */
import type { Page } from '@playwright/test';
import { drawn, expect, phoneOf, start, test } from '../helpers';
import { pageOf, textOf } from './tools';

async function typeOnPage(page: Page, words: string) {
  await page.getByRole('button', { name: 'توقيع وتعبئة', exact: true }).click();
  await page.getByRole('button', { name: 'نص', exact: true }).first().click();
  const sheet = (await page.locator('[data-page-number="1"]').first().boundingBox())!;
  await page.touchscreen.tap(sheet.x + sheet.width * 0.5, sheet.y + sheet.height * 0.3);
  await page.getByRole('dialog').getByRole('textbox').fill(words);
  await page.getByRole('dialog').getByRole('button', { name: 'تم' }).click();
  await page.getByRole('button', { name: 'تم', exact: true }).click();
}
const box = (page: Page) =>
  page.locator('[data-testid="reading-area"] [data-annotation-id] .whitespace-pre-wrap');

async function begin(page: Page, browser: Parameters<typeof pageOf>[0]) {
  await start(page, 'ar', 1, {
    waiting: [{ name: 'contract.pdf', bytes: await pageOf(browser, '<p>عقد</p>') }],
  });
  await drawn(page);
}

test('a sentence typed into a text box is all on the page', async ({ page, browser }) => {
  await begin(page, browser);
  await typeOnPage(
    page,
    'يدفع المبلغ في أول كل شهر ميلادي بحوالة إلى حساب المؤجر ويسلم الإيصال خلال ثلاثة أيام'
  );
  const hidden = await box(page).evaluate((e) => e.scrollHeight - e.clientHeight);
  expect(hidden, 'pixels of the words that are cut off').toBeLessThanOrEqual(2);
});

test('the saved file breaks the lines where the screen does', async ({ page, browser }) => {
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.fillText;
    const lines: string[] = [];
    Object.assign(window, { drawnLines: lines });
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y) {
      lines.push(text);
      return draw.call(this, text, x, y);
    };
  });
  await begin(page, browser);
  await typeOnPage(page, 'ألفان وخمسمئة ريال (2,500) لا غير');
  const onScreen = await box(page).evaluate((element) => {
    const node = element.firstChild as Text;
    const lines: string[] = [];
    let top = -Infinity;
    const range = document.createRange();
    for (let i = 0; i < node.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      if (rect.top > top + 3) {
        lines.push('');
        top = rect.top;
      }
      lines[lines.length - 1] += node.data[i];
    }
    return lines.map((line) => line.trim());
  });
  await page.evaluate(() => ((window as unknown as { drawnLines: string[] }).drawnLines.length = 0));
  await page.getByRole('button', { name: /^حفظ/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  const inFile = await page.evaluate(() => (window as unknown as { drawnLines: string[] }).drawnLines);
  expect(inFile).toEqual(onScreen);
});

test('words typed on a page are text in the saved file', async ({ page, browser }) => {
  await begin(page, browser);
  await typeOnPage(page, 'Ref 45-B/2026');
  await page.getByRole('button', { name: /^حفظ/ }).click();
  await expect.poll(() => phoneOf(page).saved.length).toBe(1);
  expect(textOf(phoneOf(page).saved[0].bytes)).toContain('45-B/2026');
});
