import { expect, test } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { makeSamplePdf, openPdf } from './helpers';

async function makeSearchablePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]);
  p1.drawText('Namat alpha first occurrence and alpha second occurrence', { x: 60, y: 760, size: 16, font });
  const p2 = doc.addPage([595, 842]);
  p2.drawText('Page two contains alpha third occurrence here', { x: 60, y: 760, size: 16, font });
  return Buffer.from(await doc.save());
}

test.describe('Phase 4.1–4.4 reader, search, drawer, context menus & presentation UX', () => {
  test('renders selectable PDF.js text layer and highlights every search match with Enter/Shift+Enter', async ({
    page,
  }) => {
    await openPdf(page, await makeSearchablePdf(), 'searchable.pdf', 2);

    // Text layer mounts with text spans inside page 1
    const textLayer = page.locator('[data-page-number="1"] [data-testid="pdf-text-layer"]');
    await expect(textLayer).toBeVisible();
    await expect.poll(async () => textLayer.locator('span').count()).toBeGreaterThan(0);

    // Open search bar via Ctrl+F
    await page.keyboard.press('Control+f');
    const searchInput = page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('alpha');

    // 3 occurrences total (2 on page 1, 1 on page 2)
    await expect(page.getByTestId('search-counter')).toContainText('1 من 3');
    await expect.poll(async () => page.locator('mark.namat-search-mark').count()).toBeGreaterThanOrEqual(2);
    await expect(page.locator('mark.namat-search-mark-active')).toHaveCount(1);

    // Enter advances to match 2, then match 3
    await searchInput.press('Enter');
    await expect(page.getByTestId('search-counter')).toContainText('2 من 3');
    await searchInput.press('Enter');
    await expect(page.getByTestId('search-counter')).toContainText('3 من 3');

    // Shift+Enter goes back to match 2
    await searchInput.press('Shift+Enter');
    await expect(page.getByTestId('search-counter')).toContainText('2 من 3');
  });

  test('Tools & Save inspector opens as a docked drawer keeping the live PDF page visible', async ({
    page,
  }) => {
    await openPdf(page, await makeSearchablePdf(), 'drawer.pdf', 2);
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();

    await expect(page.getByTestId('tools-inspector-drawer')).toBeVisible();
    await expect(page.locator('main canvas').first()).toBeVisible();

    await page.getByPlaceholder('مثال: نسخة أصلية - سري للغاية').fill('LIVE-PREVIEW');
    await expect(page.locator('main').getByText('LIVE-PREVIEW').first()).toBeVisible();
  });

  test('custom context menus open on PDF page, thumbnail, and tab', async ({ page }) => {
    const bytes = await makeSearchablePdf();
    await openPdf(page, bytes, 'ctx.pdf', 2);

    // Right-click on page 1
    await page.locator('[data-page-number="1"]').click({ button: 'right', position: { x: 120, y: 120 } });
    const menu = page.getByTestId('custom-context-menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'إضافة ملاحظة لاصقة' })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'إضافة ملاحظة لاصقة' }).click();
    await expect(menu).toHaveCount(0);

    // Right-click on thumbnail 1
    await page.getByTestId('thumbnail-page-1').click({ button: 'right' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'تكرار الصفحة' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // Right-click on document tab
    await page.locator('[data-testid^="doc-tab-"]').first().click({ button: 'right' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'إغلاق التبويب', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // Open Presentation Mode and verify the sticky note is rendered on the slide
    await page.keyboard.press('F5');
    await expect(page.getByTestId('slide-ann-note')).toHaveCount(1);
    await page.keyboard.press('Escape');
  });
});

test('a trackpad pinch (many tiny Ctrl+wheel events) zooms the page smoothly', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openPdf(page, await makeSamplePdf(3));
  const zoom = page.getByTestId('zoom-percent');
  const before = parseInt((await zoom.textContent()) ?? '0', 10);
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() =>
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -4, ctrlKey: true, cancelable: true }))
    );
  }
  await expect.poll(async () => parseInt((await zoom.textContent()) ?? '0', 10)).toBeGreaterThan(before + 5);
  const afterIn = parseInt((await zoom.textContent()) ?? '0', 10);
  for (let i = 0; i < 30; i++) {
    await page.evaluate(() =>
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 4, ctrlKey: true, cancelable: true }))
    );
  }
  await expect.poll(async () => parseInt((await zoom.textContent()) ?? '0', 10)).toBeLessThan(afterIn - 5);
});
