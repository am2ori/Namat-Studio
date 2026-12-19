import { test, expect } from '@playwright/test';
import { makeSamplePdf, openPdf } from './helpers';

test.describe('Smooth navigation & desktop layout', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('continuous jumps via next, thumbnails, and direct input render every target page with LTR badge', async ({
    page,
  }) => {
    const total = 25;
    await openPdf(page, await makeSamplePdf(total), 'slides-25.pdf', total);

    const pageInput = page.getByLabel('رقم الصفحة');
    const badge = page.locator('main [data-page-number="1"]').getByText(`1 / ${total}`);
    await expect(badge).toHaveAttribute('dir', 'ltr');

    const assertPageRenderedAndActive = async (pNum: number) => {
      await expect(pageInput).toHaveValue(String(pNum));
      await expect
        .poll(() =>
          page.evaluate((n) => {
            const c = document.querySelector<HTMLCanvasElement>(`main [data-page-number="${n}"] canvas`);
            return !!c && c.width > 300;
          }, pNum)
        )
        .toBe(true);
    };

    // Rapid next-page button clicks
    const nextBtn = page.getByLabel('التالية');
    await nextBtn.click();
    await nextBtn.click();
    await assertPageRenderedAndActive(3);

    // Jump via sidebar thumbnails (including far forward and back)
    const jumps = [5, 12, 20, 3];
    for (const target of jumps) {
      const thumb = page.getByTestId(`thumbnail-page-${target}`);
      await thumb.scrollIntoViewIfNeeded();
      await thumb.click();
      await assertPageRenderedAndActive(target);
    }

    // Direct page input jump
    await pageInput.fill('17');
    await pageInput.press('Enter');
    await assertPageRenderedAndActive(17);
  });

  test('Tools & Save drawer buttons stay strictly inside drawer horizontal bounds on desktop', async ({
    page,
  }) => {
    await openPdf(page, await makeSamplePdf(3), 'drawer-check.pdf', 3);

    await page.getByRole('button', { name: 'أدوات وحفظ' }).click();
    const drawer = page.getByTestId('tools-inspector-drawer');
    const view = page.getByTestId('tools-and-save-view');
    await expect(drawer).toBeVisible();
    await expect(view).toBeVisible();

    const overflowButtons = await view.evaluate((root) => {
      const containerRect = root.getBoundingClientRect();
      const offending: Array<{ text: string; left: number; right: number; cLeft: number; cRight: number }> =
        [];
      for (const btn of root.querySelectorAll('button')) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.left < containerRect.left - 1 || r.right > containerRect.right + 1) {
          offending.push({
            text: (btn.textContent || '').trim(),
            left: Math.round(r.left),
            right: Math.round(r.right),
            cLeft: Math.round(containerRect.left),
            cRight: Math.round(containerRect.right),
          });
        }
      }
      return offending;
    });

    expect(overflowButtons).toEqual([]);
  });
});
