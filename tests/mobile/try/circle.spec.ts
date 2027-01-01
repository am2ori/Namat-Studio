/** A circle drawn wider than it is high: the page and the saved file must show the same shape. */
import { documentWith } from '../../shared/textMarks';
import { drawn, expect, start, test } from '../helpers';

test('a wide circle is an ellipse on the screen, as in the file', async ({ page }) => {
  const circle = {
    id: 'c1',
    pageNumber: 1,
    type: 'circle' as const,
    color: '#1d4ed8',
    opacity: 1,
    strokeWidth: 3,
    fontSize: 16,
    createdAt: 1,
    x: 0.1,
    y: 0.2,
    width: 0.6,
    height: 0.1,
  };
  await start(page, 'en', 1, { waiting: [{ name: 'circle.pdf', bytes: await documentWith([circle]) }] });
  await drawn(page);
  // The file has an ellipse. A radius in pixels as large as this one's gives a box with two half circles at its ends.
  const shape = page.locator('[data-testid="reading-area"] [data-annotation-id] .rounded-full').first();
  await expect(shape).toHaveCSS('border-radius', '50%');
});
