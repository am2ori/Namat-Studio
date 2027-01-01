/** A box and a circle wider than high: the page and the saved file show the same shape, its line inside the box. */
import { greenOn } from '../shared/pageLook';
import { documentWith } from '../shared/textMarks';
import { drawn, expect, phoneOf, start, test } from './helpers';

for (const [type, part, radius] of [
  ['rect', 1, '2px'],
  ['circle', Math.PI / 4, '50%'],
] as const) {
  test(`a wide ${type} is the same on the screen and in the file`, async ({ page }) => {
    const mark = {
      id: 'shape',
      pageNumber: 1,
      type,
      color: '#00a000',
      backgroundColor: '#00a000',
      opacity: 1,
      strokeWidth: 12,
      createdAt: 1,
      x: 0.1,
      y: 0.2,
      width: 0.6,
      height: 0.1,
    };
    await start(page, 'en', 1, { waiting: [{ name: 'shape.pdf', bytes: await documentWith([mark]) }] });
    await drawn(page);
    const shape = page.locator('[data-testid="reading-area"] [data-annotation-id="shape"] > div').first();
    await expect(shape).toHaveCSS('border-radius', radius);
    await page.getByRole('button', { name: 'Tools' }).first().click();
    await page
      .getByRole('button', { name: /^Export/ })
      .first()
      .click();
    await page.getByRole('button', { name: /Final flattened copy/ }).click();
    await expect.poll(() => phoneOf(page).saved.length).toBe(1);
    const seen = (await greenOn(page, phoneOf(page).saved[0].bytes))!;
    expect(seen.x).toBeCloseTo(0.4, 2);
    expect(seen.y).toBeCloseTo(0.25, 2);
    // A line that stood half outside the box would add a seventh.
    expect(Math.abs(seen.share / (0.6 * 0.1 * part) - 1)).toBeLessThan(0.04);
  });
}
