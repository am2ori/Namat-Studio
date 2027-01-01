import { expect, test } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// The page's edge is in sight all round, and what lies over the page is as large as its drawing: a border lay under the
// drawing on two sides and moved the layers of the marks and of the text by a pixel.

test('the edge takes no room: every layer of a page is where its drawing is', async ({ page }) => {
  await openPdf(page, await makeSamplePdf(2), 'short.pdf', 2);
  const sheet = page.locator('main [data-page-number="1"]');
  await expect
    .poll(() => sheet.locator('canvas').evaluate((c: HTMLCanvasElement) => c.width))
    .toBeGreaterThan(0);
  const measured = () =>
    sheet.evaluate((el) => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10);
      };
      const layers = [...el.children].filter((c) => c.matches('[class*="inset-0"]') && c.clientWidth > 0);
      const { borderRightWidth, boxShadow } = getComputedStyle(el);
      return {
        page: box(el),
        drawing: box(el.querySelector('canvas')!),
        layers: layers.map(box),
        borderRightWidth,
        ring: boxShadow.includes('0px 0px 0px 1px'),
      };
    });
  await expect.poll(async () => (await measured()).layers.length).toBeGreaterThan(0);
  const { page: paper, drawing, layers, borderRightWidth, ring } = await measured();
  expect(drawing).toEqual(paper);
  for (const layer of layers) expect(layer).toEqual(paper);
  expect(borderRightWidth).toBe('0px');
  expect(ring).toBe(true);
});
