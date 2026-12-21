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

test('arrow keys move between pages from the pages sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'five.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdf(5),
  });
  await page.getByText('1 / 5').first().waitFor();
  await page.getByTestId('thumbnails-list').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('2 / 5').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByText('3 / 5').first()).toBeVisible();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('2 / 5').first()).toBeVisible();
  await page.keyboard.press('End');
  await expect(page.getByText('5 / 5').first()).toBeVisible();
  await page.keyboard.press('Home');
  await expect(page.getByText('1 / 5').first()).toBeVisible();
});

test('selected text keeps only a translucent highlight (no opaque rose block over the page)', async ({
  page,
}) => {
  await page.goto('/');
  await page.setInputFiles('input[type=file][accept="application/pdf"]', {
    name: 'sel.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdf(2),
  });
  await page.getByText('1 / 2').first().waitFor();
  // Tailwind `selection:` utilities on <body> were what painted an opaque rose block over the text layer.
  expect(await page.evaluate(() => document.body.className)).not.toContain('selection:');
  const span = page.locator('.namat-text-layer span').first();
  await span.waitFor();
  const box = (await span.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
  const shot = await page.screenshot({
    clip: { x: box.x, y: box.y, width: Math.max(20, box.width), height: Math.max(10, box.height) },
  });
  // Count fully opaque rose pixels (#E11D48). A translucent highlight over white is pale pink instead.
  const opaque = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] > 200 && d[k + 1] < 60 && d[k + 2] < 100) n++;
    return n;
  }, shot.toString('base64'));
  expect(opaque).toBe(0);
});
