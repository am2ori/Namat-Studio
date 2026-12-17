import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';

async function makePdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    doc.addPage([400, 300]).drawText(`Page ${i}`, { x: 50, y: 150, size: 24, font });
  }
  return Buffer.from(await doc.save());
}

test('thumbnails are rendered on demand, not for the whole document', async ({ page }) => {
  const total = 150;
  await page.setViewportSize({ width: 1400, height: 900 }); // wide enough for the pages sidebar
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'many.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdf(total),
  });
  await page.getByText(`1 / ${total}`).first().waitFor();

  const sidebar = page.locator('aside img[alt^="Page "]');
  await expect.poll(() => sidebar.count()).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  const initial = await sidebar.count();
  expect(initial).toBeLessThan(30); // used to be all 150, one after another

  // Scrolling the list to the end loads the last page's thumbnail on demand.
  await page.evaluate(() => {
    const list = document.querySelector('aside .overflow-y-auto') as HTMLElement;
    list.scrollTo(0, list.scrollHeight);
  });
  await expect(page.locator(`aside img[alt="Page ${total}"]`)).toBeVisible();
  expect(await sidebar.count()).toBeLessThan(60);
});

test('search finds text on the last pages of a long document', async ({ page }) => {
  const total = 80;
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'many.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdf(total),
  });
  await page.getByText(`1 / ${total}`).first().waitFor();

  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  await page.getByPlaceholder('ابحث عن أي كلمة داخل المستند...').fill(`Page ${total}`);

  // Indexing is incremental: the match appears once the indexer has reached the last page, and is
  // then offered as a button that jumps there.
  const hit = page.getByRole('button', { name: `صفحة ${total}`, exact: true });
  await expect(hit).toBeVisible({ timeout: 30_000 });
  await hit.click();
  await expect(page.getByText(`${total} / ${total}`).first()).toBeVisible();
});
