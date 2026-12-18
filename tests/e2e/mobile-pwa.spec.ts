import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { makeSamplePdf, openPdf } from './helpers';

test.describe('Mobile PWA Experience (Path 1 + Store-Ready Adapter)', () => {
  test('iPhone/Android share sheet shares edited PDF, clears unsaved dot, and mobile Tools sheet opens/closes cleanly', async ({
    page,
  }) => {
    // Emulate iPhone 14 viewport + Web Share API Level 2 (files support)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const w = window as unknown as {
        __sharedFiles?: Array<{ name: string; type: string; bytes: number[]; title?: string }>;
      };
      w.__sharedFiles = [];
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: (data?: ShareData) => Boolean(data?.files && data.files.length > 0),
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => {
          const file = data.files?.[0];
          const bytes = file ? Array.from(new Uint8Array(await file.arrayBuffer())) : [];
          w.__sharedFiles!.push({
            name: file?.name ?? '',
            type: file?.type ?? '',
            bytes,
            title: data.title,
          });
        },
      });
    });

    await openPdf(page, await makeSamplePdf(2), 'mobile-contract.pdf', 2);

    // Quick Share button appears on mobile share-capable devices
    const shareBtn = page.getByTestId('toolbar-share-btn');
    await expect(shareBtn).toBeVisible();

    // Add a quick edit so the tab becomes dirty
    const bar = page.locator('div.z-30.shadow-sm.shrink-0.border-b').first();
    await bar.getByRole('button', { name: 'تعديل وتوقيع' }).click();
    await bar.getByRole('button', { name: 'مستطيل' }).click();
    const frame = page.locator('main [data-page-number="1"]');
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 100, { steps: 5 });
    await page.mouse.up();
    await expect(page.getByTestId('unsaved-dot')).toBeVisible();

    // Open Tools & Save on mobile: shows full-screen mobile sheet with "العودة للمستند" button
    await bar.getByRole('button', { name: 'أدوات وحفظ' }).click();
    await expect(page.getByTestId('tools-inspector-drawer')).toBeVisible();
    await expect(page.getByTestId('close-mobile-tools-drawer')).toBeVisible();
    await page.getByTestId('close-mobile-tools-drawer').click();
    await expect(page.getByTestId('tools-inspector-drawer')).toHaveCount(0);

    // Tap Share: sends valid editable PDF to OS Share Sheet and clears unsaved indicator
    await shareBtn.click();
    await expect(page.getByTestId('unsaved-dot')).toHaveCount(0);

    const shared = await page.evaluate(() => {
      const w = window as unknown as {
        __sharedFiles: Array<{ name: string; type: string; bytes: number[]; title?: string }>;
      };
      return w.__sharedFiles;
    });
    expect(shared).toHaveLength(1);
    expect(shared[0].name).toBe('mobile-contract.pdf');
    expect(shared[0].type).toBe('application/pdf');
    const parsed = await PDFDocument.load(new Uint8Array(shared[0].bytes));
    expect(parsed.getPageCount()).toBe(2);
  });

  test('installed standalone PWA mode hides redundant "Install on Mobile & Devices" prompt', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
    });

    await page.goto('/');
    await expect(page.getByTestId('app-menu-bar')).toBeVisible();
    await expect(page.getByRole('button', { name: 'تثبيت على الجوال والأجهزة' })).toHaveCount(0);
  });
});
