import { test, expect, type Page } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

// Drawn annotations (pen, highlighter, arrow) must look the same wherever they are moved,
// resized or duplicated, and arrows must point from where the drag started to where it ended.

const toolbarOf = (page: Page) => page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();

async function startEditing(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(2), 'two.pdf', 2);
  await toolbarOf(page).getByRole('button', { name: 'تعديل وتوقيع' }).click();
}

const pageFrame = (page: Page) => page.locator('main [data-page-number="1"]');

async function dragOnPage(page: Page, from: [number, number], to: [number, number], steps = 12) {
  const box = (await pageFrame(page).boundingBox())!;
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps });
  await page.mouse.up();
  // the hint banner disappears once the tool resets, which shifts the page: measure again
  return (await pageFrame(page).boundingBox())!;
}

const center = (b: { x: number; y: number; width: number; height: number }) => ({
  x: b.x + b.width / 2,
  y: b.y + b.height / 2,
});

test('a pen stroke stays inside its selection box after moving, resizing and duplicating', async ({
  page,
}) => {
  await startEditing(page);
  await toolbarOf(page).getByRole('button', { name: 'قلم حر' }).click();
  await dragOnPage(page, [60, 80], [200, 160]);

  const stroke = pageFrame(page).locator('svg path[stroke]').first();
  const annBox = pageFrame(page).locator('div.group.absolute').first();
  await expect(stroke).toBeVisible();

  const inside = async (strokeLoc = stroke, boxLoc = annBox) => {
    const s = (await strokeLoc.boundingBox())!;
    const b = (await boxLoc.boundingBox())!;
    const tol = 12; // stroke width / rounding
    return (
      s.x >= b.x - tol &&
      s.y >= b.y - tol &&
      s.x + s.width <= b.x + b.width + tol &&
      s.y + s.height <= b.y + b.height + tol
    );
  };
  expect(await inside()).toBe(true);

  // move: drag from inside the box to a point 120px right / 90px down
  const before = center((await stroke.boundingBox())!);
  const b0 = center((await annBox.boundingBox())!);
  await page.mouse.move(b0.x, b0.y);
  await page.mouse.down();
  await page.mouse.move(b0.x + 120, b0.y + 90, { steps: 10 });
  await page.mouse.up();
  const after = center((await stroke.boundingBox())!);
  expect(after.x - before.x).toBeGreaterThan(100);
  expect(after.y - before.y).toBeGreaterThan(70);
  expect(await inside()).toBe(true);

  // resize with the "+" button of the quick bar: the stroke grows with its box
  const sizeBefore = (await stroke.boundingBox())!;
  await page.getByTitle('تكبير الحجم').click();
  const sizeAfter = (await stroke.boundingBox())!;
  expect(sizeAfter.width).toBeGreaterThan(sizeBefore.width * 1.05);
  expect(await inside()).toBe(true);

  // duplicate: the copy is drawn next to the original, not on top of it
  await page.getByTitle('تكرار العنصر').click();
  await expect(pageFrame(page).locator('svg path[stroke]')).toHaveCount(2);
  const strokes = pageFrame(page).locator('svg path[stroke]');
  const a = center((await strokes.nth(0).boundingBox())!);
  const c = center((await strokes.nth(1).boundingBox())!);
  expect(Math.hypot(a.x - c.x, a.y - c.y)).toBeGreaterThan(8);
});

test('an arrow points from where the drag started to where it ended, at any angle', async ({ page }) => {
  await startEditing(page);

  const drawArrow = async (from: [number, number], to: [number, number]) => {
    await page.locator('button:has(svg.lucide-arrow-left)').click();
    return dragOnPage(page, from, to);
  };

  // down and to the right
  let frame = await drawArrow([80, 70], [220, 200]);
  let line = pageFrame(page).locator('svg line[stroke="#dc2626"]').last();
  let head = pageFrame(page).locator('svg polygon[fill="#dc2626"]').last();
  let lb = (await line.boundingBox())!;
  expect(lb.width).toBeGreaterThan(110);
  expect(lb.height).toBeGreaterThan(100); // a diagonal, not a horizontal bar
  let hc = center((await head.boundingBox())!);
  expect(Math.hypot(hc.x - (frame.x + 220), hc.y - (frame.y + 200))).toBeLessThan(20); // head at the end

  // up and to the left (the opposite direction)
  frame = await drawArrow([300, 250], [180, 120]);
  line = pageFrame(page).locator('svg line[stroke="#dc2626"]').last();
  head = pageFrame(page).locator('svg polygon[fill="#dc2626"]').last();
  lb = (await line.boundingBox())!;
  expect(lb.width).toBeGreaterThan(100);
  expect(lb.height).toBeGreaterThan(100);
  hc = center((await head.boundingBox())!);
  expect(Math.hypot(hc.x - (frame.x + 180), hc.y - (frame.y + 120))).toBeLessThan(20);
});
