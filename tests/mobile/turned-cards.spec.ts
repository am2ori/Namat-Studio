/**
 * On a tablet the strip beside the page and the grid of pages ask for the same pictures. One of them losing sight of a
 * page must not withdraw what the other asked for.
 */
import fs from 'node:fs';
import { expect, openFiles, start, test } from './helpers';

const BYTES = fs.readFileSync('mobile/store-pictures/documents/en/garden-report.pdf');

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 800, height: 1280 },
]) {
  test(`every card in sight has its picture after turning pages, ${viewport.width} wide`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await start(page, 'en');
    await openFiles(page, 'en', [{ name: 'garden-report.pdf', bytes: BYTES }]);
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    const blankInSight = () =>
      page.$$eval('[data-page-card]', (cards) =>
        cards
          .filter((c) => c.getBoundingClientRect().top < innerHeight && !c.querySelector('img'))
          .map((c) => (c as HTMLElement).dataset.pageCard)
      );
    await expect.poll(blankInSight).toEqual([]);
    await page.getByRole('button', { name: /^Select/ }).click();
    for (const n of [2, 3]) await page.getByRole('button', { name: `Page ${n}`, exact: true }).click();
    await page.getByRole('button', { name: /^(Turn|Rotate) right/ }).click();
    await expect(page.getByTestId('toast').getByText('Turned pages: 2')).toBeVisible(); // the cards are drawn anew from here on
    await expect.poll(blankInSight).toEqual([]);
  });
}
