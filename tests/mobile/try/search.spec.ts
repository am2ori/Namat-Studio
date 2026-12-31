/** Search in a long document: "no results" is said only once every page has been looked at. */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { drawn, expect, start, test } from '../helpers';

test('search does not say "no results" while it is still reading', async ({ page }) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 300; i++)
    doc
      .addPage([595, 842])
      .drawText(i === 300 ? 'zebra' : `page ${i} of many words`, { x: 60, y: 700, font });
  await start(page, 'en', 1, { waiting: [{ name: 'long.pdf', bytes: Buffer.from(await doc.save()) }] });
  await drawn(page);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    new MutationObserver(() => {
      const now = document.querySelector('[data-testid="search-counter"]')?.textContent;
      if (now && said.at(-1) !== now) said.push(now);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole('search').locator('input').fill('zebra');
  await expect(page.getByTestId('search-counter')).toContainText('1 of 1', { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).not.toContain(
    'No results'
  );
});
