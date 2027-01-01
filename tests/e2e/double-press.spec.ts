/** Many people press everything twice: the second of two quick presses must not hit another page or what lies below. */
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { installFakeSavePicker, openPdf, readSaves } from './helpers';

const toolbarOf = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

/** Pages told apart by their width: 401, 402 and so on. */
async function openNumbered(page: Page, pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= pages; i++) doc.addPage([400 + i, 300]).drawText('.', { x: 1, y: 1 });
  await openPdf(page, Buffer.from(await doc.save()), 'numbered.pdf', pages);
  await toolbarOf(page).getByRole('button', { name: 'الصفحات' }).first().click();
}

async function savedPages(page: Page) {
  const before = (await readSaves(page)).length;
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await readSaves(page)).length).toBe(before + 1);
  const doc = await PDFDocument.load((await readSaves(page)).at(-1)!);
  return doc.getPages().map((p) => Math.round(p.getWidth()) - 400);
}

/** Presses buttons of the page cards one after the other, before the first step is done. */
async function pressAtOnce(page: Page, presses: [title: string, page: number][]) {
  const buttons = await Promise.all(
    presses.map(([title, n]) =>
      page
        .getByTitle(title)
        .nth(n - 1)
        .elementHandle()
    )
  );
  await page.evaluate((list) => list.forEach((b) => (b as HTMLElement).click()), buttons);
}

test.beforeEach(async ({ page }) => {
  await installFakeSavePicker(page);
  await page.setViewportSize({ width: 1400, height: 900 });
});

test('"Delete page" double-clicked deletes that page and no other', async ({ page }) => {
  await openNumbered(page, 4);
  for (const delay of [0, 120]) {
    await page.getByTitle('حذف الصفحة').nth(1).dblclick({ delay });
    await page.waitForTimeout(800);
  }
  // The page after it moved up under the mouse, and went with the second double click.
  expect(await savedPages(page)).toEqual([1, 4]);
});

test('pages are deleted and moved as they stood when they were pressed', async ({ page }) => {
  await openNumbered(page, 6);
  await pressAtOnce(page, [
    ['حذف الصفحة', 2],
    ['حذف الصفحة', 2],
    ['حذف الصفحة', 5],
  ]);
  await expect(page.getByTitle('حذف الصفحة')).toHaveCount(4);
  expect(await savedPages(page)).toEqual([1, 3, 4, 6]);
});

test('a double click that closes a dialog does not go on to what lies below', async ({ page }) => {
  await openNumbered(page, 2);
  await toolbarOf(page).getByRole('button', { name: 'قراءة وتعبئة' }).click();
  // Below the dialog's button there is something to press from now on.
  await page.evaluate(() => {
    const below = document.createElement('button');
    below.textContent = 'below';
    below.style.cssText = 'position:fixed;inset:0;z-index:40';
    below.onclick = () => (below.textContent = 'pressed');
    document.body.append(below);
    const dialog = document.createElement('div');
    dialog.innerHTML = '<button style="position:fixed;inset:40%;z-index:41">close</button>';
    dialog.firstElementChild!.addEventListener('click', () => dialog.remove());
    document.body.append(dialog);
  });
  const { width, height } = page.viewportSize()!;
  await page.mouse.dblclick(width / 2, height / 2, { delay: 60 });
  await expect(page.getByRole('button', { name: 'close' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'below' })).toHaveCount(1);
  // A moment later the same place can be pressed.
  await page.waitForTimeout(600);
  await page.mouse.click(width / 2, height / 2);
  await expect(page.getByRole('button', { name: 'pressed' })).toHaveCount(1);
});
