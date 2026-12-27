import { expect, test } from '@playwright/test';
import { PDFDocument, PDFName, PDFString, StandardFonts, type PDFPage } from 'pdf-lib';
import { openPdf } from './helpers';

/** Three pages; the first has a web link, a link to page 3, and one that runs a script. */
async function pdfWithLinks(turned = false): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [1, 2, 3].map((n) => {
    const page = doc.addPage([400, 300]);
    page.drawText(`Page ${n}`, { x: 50, y: 250, size: 20, font });
    return page;
  });
  const link = (page: PDFPage, y: number, more: Record<string, unknown>) =>
    page.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [50, y, 200, y + 20],
          Border: [0, 0, 0],
          ...more,
        } as never)
      )
    );
  const action = (S: string, key: string, value: string) => ({
    A: { Type: 'Action', S, [key]: PDFString.of(value) },
  });
  link(pages[0], 200, action('URI', 'URI', 'https://example.com/namat'));
  link(pages[0], 150, { Dest: [pages[2].ref, PDFName.of('Fit')] });
  link(pages[0], 100, action('JavaScript', 'JS', 'app.alert(1)'));
  link(pages[0], 50, action('URI', 'URI', 'file:///etc/passwd'));
  if (turned) pages[0].setRotation({ type: 'degrees', angle: 90 } as never);
  return Buffer.from(await doc.save());
}

test('a web link in the document opens in the browser, and nothing dangerous is a link', async ({
  page,
  context,
}) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'the linked page' }));
  await openPdf(page, await pdfWithLinks());
  const sheet = page.locator('[data-page-number="1"]');
  const links = sheet.locator('a[href]');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute('title', 'https://example.com/namat'); // where it goes, before the click
  const [opened] = await Promise.all([context.waitForEvent('page'), links.click()]);
  await expect(opened).toHaveURL('https://example.com/namat');
  await expect(sheet.getByRole('button', { name: /الانتقال إلى صفحة/ })).toHaveCount(1);
});

test('a link to another page of the document goes there', async ({ page }) => {
  await openPdf(page, await pdfWithLinks());
  await page.getByRole('button', { name: 'الانتقال إلى صفحة 3' }).click();
  await expect(page.locator('[data-page-number="3"]')).toBeInViewport({ ratio: 0.5 });
  await expect(page.getByText('3 / 3').first()).toBeVisible();
});

test('links lie over their text on a turned page too, and rest while a tool is drawing', async ({ page }) => {
  await openPdf(page, await pdfWithLinks(true));
  const link = page.locator('[data-page-number="1"] a[href]');
  await expect(link).toHaveCount(1);
  const place = await link.evaluate((el) => {
    const sheet = el.closest('[data-page-number]')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return [
      (box.x - sheet.x) / sheet.width,
      (box.y - sheet.y) / sheet.height,
      box.width / sheet.width,
      box.height / sheet.height,
    ];
  });
  [200 / 300, 50 / 400, 20 / 300, 150 / 400].forEach((n, i) => expect(place[i]).toBeCloseTo(n, 1.5));

  await page.getByRole('button', { name: 'تعديل وتوقيع' }).first().click();
  await page.getByRole('button', { name: /تظليل/ }).first().click();
  await expect(link).toHaveCount(0);
});
