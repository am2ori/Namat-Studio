import { test, expect, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { makeSamplePdf } from './helpers';
import { startDesktop } from './fakeDesktop';

/**
 * What the desktop app does with files, the printer, its window and links. The Rust side is played by `FakeDesktop`;
 * the real program is tested by `scripts/desktop-functions-test.mjs`.
 */
const FILE = '/docs/report.pdf';
const OTHER = '/docs/other.pdf';
const WATERMARK_INPUT = 'مثال: نسخة أصلية - سري للغاية';

const tabs = (page: Page) => page.locator('[data-testid^="doc-tab-"]');
const dot = (page: Page) => page.getByTestId('unsaved-dot');
const toast = (page: Page) => page.getByTestId('toast');
const question = (page: Page) => page.getByTestId('confirm-dialog');
const pageShown = (page: Page, text: string) => expect(page.getByText(text).first()).toBeVisible();

async function edit(page: Page, watermark = 'DRAFT') {
  await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
  await page.locator('input[type=checkbox]').nth(0).check();
  await page.getByPlaceholder(WATERMARK_INPUT).fill(watermark);
  await expect(dot(page)).toHaveCount(1);
}

test.describe('opening files', () => {
  test('a double-clicked file opens once: again shows its tab, also after the tab was closed', async ({
    page,
  }) => {
    const desktop = await startDesktop(
      page,
      { [FILE]: await makeSamplePdf(3), [OTHER]: await makeSamplePdf(2) },
      [FILE]
    );
    await pageShown(page, '1 / 3');
    await desktop.handOver(OTHER);
    await pageShown(page, '1 / 2');
    await expect(tabs(page)).toHaveCount(2);

    await desktop.handOver(FILE); // already open
    await pageShown(page, '1 / 3');
    await expect(tabs(page)).toHaveCount(2);

    await page.keyboard.press('Control+w');
    await expect(tabs(page)).toHaveCount(1);
    await desktop.handOver(FILE); // closed before
    await expect(tabs(page)).toHaveCount(2);
    await pageShown(page, '1 / 3');
  });

  test('a file that cannot be read says so, and the next one still opens', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) }, []);
    await desktop.handOver('/docs/gone.pdf', FILE);
    await pageShown(page, '1 / 3');
    await expect(toast(page)).toContainText('gone.pdf');
    await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
  });

  test('opening a file from the start page over another document shows it', async ({ page }) => {
    const desktop = await startDesktop(
      page,
      { [FILE]: await makeSamplePdf(3), [OTHER]: await makeSamplePdf(2) },
      [FILE]
    );
    await pageShown(page, '1 / 3');
    await page.getByTestId('brand-home').click();
    await desktop.handOver(OTHER);
    await pageShown(page, '1 / 2');
    await expect(page.getByText('فتح ملف PDF من جهازك')).toHaveCount(0);
  });

  test('a recent file opens from the disk as it is now, and saves back to it', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await page.waitForTimeout(500);
    desktop.disk.set(FILE, await makeSamplePdf(4)); // another program changed it
    await desktop.restart();
    await page.getByText('report.pdf').first().click();
    await pageShown(page, '1 / 4');
    await edit(page);
    await page.keyboard.press('Control+s');
    await expect.poll(() => desktop.count('save_pdf_overwrite')).toBe(1);
    expect(desktop.count('save_file_as')).toBe(0);
    await expect(dot(page)).toHaveCount(0);
  });

  test('a recent file that was moved opens the copy kept in the app, and says so', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await page.waitForTimeout(500);
    desktop.disk.delete(FILE);
    await desktop.restart();
    await page.getByText('report.pdf').first().click();
    await pageShown(page, '1 / 3');
    await expect(toast(page)).toContainText('نُقل أو حُذف');
    desktop.saveTo = () => '/docs/again.pdf';
    await page.keyboard.press('Control+s');
    await expect.poll(() => desktop.disk.has('/docs/again.pdf')).toBe(true);
  });

  test('work that was not saved when the app stopped comes back with the file', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'BEFORE THE POWER CUT');
    await page.waitForTimeout(1800); // written to "Recent files" a moment after the change
    await desktop.restart();
    await desktop.handOver(FILE);
    await pageShown(page, '1 / 3');
    await expect(toast(page)).toContainText('استرجعنا');
    await expect(dot(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    await expect(page.getByPlaceholder(WATERMARK_INPUT)).toHaveValue('BEFORE THE POWER CUT');
  });
});

test.describe('saving', () => {
  test('a file that cannot be written says so and asks for another place', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page);
    desktop.readOnly.add(FILE);
    let suggested = '';
    desktop.saveTo = (name) => {
      suggested = name;
      return null; // cancelled
    };
    await page.keyboard.press('Control+s');
    await expect(toast(page)).toContainText('تعذر الحفظ فوق الملف الأصلي');
    await expect.poll(() => suggested).toBe('report.pdf');
    await expect(dot(page)).toHaveCount(1); // still not saved

    desktop.saveTo = () => '/docs/second.pdf';
    await page.keyboard.press('Control+s');
    await expect(dot(page)).toHaveCount(0);
    await expect(tabs(page).first()).toContainText('second.pdf');
    // from now on this is the file
    await edit(page, 'AGAIN');
    await page.keyboard.press('Control+s');
    await expect(dot(page)).toHaveCount(0);
    expect(desktop.last('save_pdf_overwrite')?.headers['x-namat-path']).toBe(
      encodeURIComponent('/docs/second.pdf')
    );
  });

  test('a saved file keeps its name and its place: the next Ctrl+S writes there again', async ({ page }) => {
    const desktop = await startDesktop(page, {
      [FILE]: await makeSamplePdf(3),
      [OTHER]: await makeSamplePdf(2),
    });
    await pageShown(page, '1 / 2');
    for (const [i, watermark] of ['FIRST', 'SECOND'].entries()) {
      await edit(page, watermark);
      await page.keyboard.press('Control+s');
      await expect(dot(page)).toHaveCount(0);
      expect(desktop.count('save_pdf_overwrite')).toBe(i + 1);
      await expect(tabs(page).nth(1)).toHaveText('other.pdf');
      await page.keyboard.press('Control+Tab'); // and it is still so after looking at another file
      await pageShown(page, '1 / 3');
      await page.keyboard.press('Control+Tab');
      await pageShown(page, '1 / 2');
      await expect(tabs(page).nth(1)).toHaveText('other.pdf');
    }
    expect(desktop.count('save_file_as')).toBe(0);
  });

  test('pressing Ctrl+S twice quickly writes once', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page);
    await page.keyboard.press('Control+s');
    await page.keyboard.press('Control+s');
    await expect(dot(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(desktop.count('save_pdf_overwrite')).toBe(1);
  });

  test('a page saved as a picture is a real PNG with the edits on it, where the user chose', async ({
    page,
  }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await page.getByTitle('تعديل وتوقيع').click();
    await page.getByRole('button', { name: '✓', exact: true }).click();
    const savePicture = async (path: string) => {
      desktop.saveTo = () => path;
      await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
      await page.getByRole('button', { name: 'حفظ الصفحة كصورة' }).click();
      await expect.poll(() => desktop.disk.has(path)).toBe(true);
      return desktop.disk.get(path)!;
    };
    const withMark = await savePicture('/docs/with-mark.png');
    expect(withMark.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(withMark.readUInt32BE(16)).toBe(1600);
    expect(decodeURIComponent(desktop.last('save_file_as')!.headers['x-namat-name'])).toBe(
      'report-صفحة-1.png'
    );
    await expect(toast(page)).toContainText('with-mark.png');

    await page.keyboard.press('Control+z');
    const plain = await savePicture('/docs/plain.png');
    expect(plain.equals(withMark)).toBe(false);
  });

  test('cancelling the dialog for a copy does not claim that anything was saved', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    desktop.saveTo = () => null;
    await page.keyboard.press('Control+Shift+s');
    await expect.poll(() => desktop.count('save_file_as')).toBe(1);
    await page.waitForTimeout(300);
    await expect(toast(page)).toHaveCount(0);
  });
});

test.describe('no work is lost or mixed up', () => {
  const restart = async (page: Page, desktop: Awaited<ReturnType<typeof startDesktop>>, open: string) => {
    await desktop.restart();
    await page.getByText(open).first().click();
    await expect(tabs(page)).toHaveCount(1);
  };
  const watermark = async (page: Page) => {
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    const isOn = await page.locator('input[type=checkbox]').nth(0).isChecked();
    return isOn ? page.getByPlaceholder(WATERMARK_INPUT).inputValue() : null;
  };
  const LONG_ENOUGH = 1800; // changes are written to "Recent files" a moment after they are made

  test('after "save and close" the next start shows what was saved, not an older draft', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'FIRST');
    await page.waitForTimeout(LONG_ENOUGH);
    await edit(page, 'SECOND');
    await desktop.send('namat:close-requested');
    await page.getByTestId('confirm-save').click();
    await expect.poll(() => desktop.count('close_window')).toBe(1);
    await restart(page, desktop, 'report.pdf');
    await expect(dot(page)).toHaveCount(0);
    expect(await watermark(page)).toBe('SECOND');
  });

  test('saving and looking at another file at once is remembered as saved', async ({ page }) => {
    const desktop = await startDesktop(page, {
      [OTHER]: await makeSamplePdf(2),
      [FILE]: await makeSamplePdf(3),
    });
    await pageShown(page, '1 / 3');
    await edit(page, 'FIRST');
    await page.waitForTimeout(LONG_ENOUGH);
    await edit(page, 'SECOND');
    await page.keyboard.press('Control+s');
    await expect(dot(page)).toHaveCount(0);
    await page.keyboard.press('Control+Tab');
    await pageShown(page, '1 / 2');
    await restart(page, desktop, 'report.pdf');
    await expect(dot(page)).toHaveCount(0);
    expect(await watermark(page)).toBe('SECOND');
  });

  test('changes made right before looking at another file come back after a crash', async ({ page }) => {
    const desktop = await startDesktop(page, {
      [OTHER]: await makeSamplePdf(2),
      [FILE]: await makeSamplePdf(3),
    });
    await pageShown(page, '1 / 3');
    await edit(page, 'JUST NOW');
    await page.keyboard.press('Control+Tab');
    await pageShown(page, '1 / 2');
    await page.waitForTimeout(300);
    await restart(page, desktop, 'report.pdf');
    await expect(dot(page)).toHaveCount(1);
    expect(await watermark(page)).toBe('JUST NOW');
  });

  test('a file saved under another name and the original are two files from then on', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'FOR THE CLIENT');
    await page.waitForTimeout(LONG_ENOUGH);
    desktop.saveTo = () => '/docs/client.pdf';
    await page.keyboard.press('Control+Shift+s');
    await expect(tabs(page).first()).toContainText('client.pdf');
    await expect(dot(page)).toHaveCount(0);

    await desktop.handOver(FILE); // the original again: it never had the change
    await expect(tabs(page)).toHaveCount(2);
    expect(await watermark(page)).toBeNull();
    await page.keyboard.press('Control+Tab');
    await expect(page.getByPlaceholder(WATERMARK_INPUT)).toHaveValue('FOR THE CLIENT');
    await page.getByPlaceholder(WATERMARK_INPUT).fill('NOT SAVED');
    await page.keyboard.press('Control+Tab');
    await page.waitForTimeout(LONG_ENOUGH);

    await restart(page, desktop, 'client.pdf');
    await expect(dot(page)).toHaveCount(1);
    expect(await watermark(page)).toBe('NOT SAVED');
    await desktop.handOver(FILE);
    await expect(tabs(page)).toHaveCount(2);
    expect(await watermark(page)).toBeNull();
    await expect(dot(page)).toHaveCount(1); // only the other one
  });

  test('a new document saved to the disk is in the recent files once', async ({ page }) => {
    const desktop = await startDesktop(page);
    await page.keyboard.press('Control+n');
    await expect(tabs(page)).toHaveCount(1);
    await page.waitForTimeout(LONG_ENOUGH);
    desktop.saveTo = () => '/docs/letter.pdf';
    await page.keyboard.press('Control+s');
    await expect(tabs(page).first()).toContainText('letter.pdf');
    await page.waitForTimeout(LONG_ENOUGH);
    await desktop.restart();
    await expect(page.getByText('letter.pdf').first()).toBeVisible();
    await expect(page.getByText('مستند-جديد-فارغ.pdf')).toHaveCount(0);
  });

  test('a file that another program changed is not overwritten without asking', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'MINE');
    const theirs = await makeSamplePdf(5);
    desktop.disk.set(FILE, theirs);

    await page.keyboard.press('Control+s');
    await expect(question(page)).toContainText('report.pdf');
    await page.getByTestId('confirm-cancel').click();
    await expect(dot(page)).toHaveCount(1);
    expect(desktop.disk.get(FILE)!.equals(theirs)).toBe(true);

    desktop.saveTo = () => '/docs/mine.pdf';
    await page.keyboard.press('Control+s');
    await page.getByTestId('confirm-new').click();
    await expect(tabs(page).first()).toContainText('mine.pdf');
    await expect(dot(page)).toHaveCount(0);
    expect(desktop.disk.get(FILE)!.equals(theirs)).toBe(true);

    await desktop.handOver(FILE);
    await expect(tabs(page)).toHaveCount(2);
    await expect(page.getByText('الصفحات (5)')).toBeVisible();
    await page.keyboard.press('Control+w');
    await expect(tabs(page)).toHaveCount(1);

    await edit(page, 'MINE AGAIN'); // back in mine.pdf, which nobody else touched
    await page.keyboard.press('Control+s');
    await expect(dot(page)).toHaveCount(0);
    await edit(page, 'OVER IT');
    desktop.disk.set('/docs/mine.pdf', theirs);
    await page.keyboard.press('Control+s');
    await page.getByTestId('confirm-original').click();
    await expect(dot(page)).toHaveCount(0);
    expect(desktop.disk.get('/docs/mine.pdf')!.equals(theirs)).toBe(false);
  });

  test('unsaved work on a file that changed since comes back as a copy, next to the file', async ({
    page,
  }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'MY DRAFT');
    await page.waitForTimeout(LONG_ENOUGH);
    desktop.disk.set(FILE, await makeSamplePdf(5));
    await desktop.restart();
    await desktop.handOver(FILE);
    await pageShown(page, '1 / 3');
    await expect(toast(page)).toContainText('نسخة منفصلة');
    expect(await watermark(page)).toBe('MY DRAFT');

    await desktop.handOver(FILE); // the file itself
    await expect(tabs(page)).toHaveCount(2);
    await expect(page.getByText('الصفحات (5)')).toBeVisible();
    await page.waitForTimeout(LONG_ENOUGH);
    await desktop.restart(); // the draft is still there, and it is not the file
    await page.getByText('report.pdf').first().click();
    await expect(tabs(page)).toHaveCount(1);
    await page.getByTestId('brand-home').click();
    await expect(page.getByText('3 صفحات • آخر صفحة')).toHaveCount(1);
    await expect(page.getByText('5 صفحات • آخر صفحة')).toHaveCount(1);
  });

  test('a page operation never hits a file that comes on the screen meanwhile', async ({ page }) => {
    const desktop = await startDesktop(
      page,
      { [FILE]: await makeSamplePdf(3), [OTHER]: await makeSamplePdf(4) },
      [FILE]
    );
    await pageShown(page, '1 / 3');
    await page.getByRole('button', { name: 'الصفحات', exact: true }).first().click();
    await page.evaluate(() => {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      crypto.subtle.digest = async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 1500)); // a large file takes its time to open
        return digest(...args);
      };
    });
    await desktop.handOver(OTHER);
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'تدوير الكل' }).click();
    await expect(page.getByText('(4 صفحات)')).toBeVisible();
    await expect(toast(page)).toContainText('ظهر ملف آخر');
    await expect(dot(page)).toHaveCount(0);
  });

  test('undo right after a page operation takes back that one, and only that one', async ({ page }) => {
    await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await page.getByTitle('تعديل وتوقيع').click();
    await page.getByRole('button', { name: '✓', exact: true }).click();
    const marks = page.locator('main [data-page-number="1"] div.group.absolute');
    await expect(marks).toHaveCount(1);
    await page.getByRole('button', { name: 'الصفحات', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'صفحة فارغة' })).toBeVisible(); // this view loads when it is needed
    await page.evaluate(() => {
      const button = (name: string) =>
        [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
      button('صفحة فارغة').click();
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true })
      );
    });
    await page.waitForTimeout(1000);
    await expect(page.getByText('(3 صفحات)')).toBeVisible();
    await page.getByTitle('تعديل وتوقيع').click();
    await expect(marks).toHaveCount(1);
  });
});

test.describe('printing', () => {
  test('puts the pages of the document on paper with their edits, and nothing of the app', async ({
    page,
  }) => {
    const mixed = await PDFDocument.create();
    for (const [width, height] of [
      [595, 842],
      [842, 595],
      [595, 842],
    ] as const) {
      mixed.addPage([width, height]).drawText(`Page ${width}`, { x: 50, y: 300, size: 40 });
    }
    const desktop = await startDesktop(page, { [FILE]: Buffer.from(await mixed.save()) });
    await pageShown(page, '1 / 3');
    await edit(page, 'CONFIDENTIAL');

    let sheets: { width: number; height: number }[] = [];
    let shownOnPaper: string[] = [];
    let pictures: number[][] = [];
    let ink = 0;
    desktop.whilePrinting = async () => {
      const paper = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }));
      sheets = paper.getPages().map((sheet) => sheet.getSize());
      await page.emulateMedia({ media: 'print' });
      shownOnPaper = await page.evaluate(() =>
        Array.from(document.body.children)
          .filter((el) => getComputedStyle(el).display !== 'none')
          .map((el) => el.id)
      );
      pictures = await page.locator('#print-pages img').evaluateAll((all) =>
        all.map((img) => {
          const { width, height } = img.getBoundingClientRect();
          return [Math.round(width * 0.75), Math.round(height * 0.75)]; // in points
        })
      );
      // the watermark crosses the middle of the page, where the document itself is empty
      ink = await page.evaluate(() => {
        const img = document.querySelector<HTMLImageElement>('#print-pages img')!;
        const canvas = document.createElement('canvas');
        canvas.width = 200;
        canvas.height = 200;
        const context = canvas.getContext('2d')!;
        context.drawImage(
          img,
          img.naturalWidth * 0.35,
          img.naturalHeight * 0.35,
          img.naturalWidth * 0.3,
          img.naturalHeight * 0.3,
          0,
          0,
          200,
          200
        );
        const { data } = context.getImageData(0, 0, 200, 200);
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 1] < 245) dark++;
        return dark;
      });
      await page.emulateMedia({ media: null });
    };

    await page.keyboard.press('Control+p');
    await expect.poll(() => shownOnPaper).toEqual(['print-pages']);
    await expect.poll(() => ink).toBeGreaterThan(100);
    expect(sheets.map((s) => [Math.round(s.width), Math.round(s.height)])).toEqual([
      [595, 842],
      [842, 595],
      [595, 842],
    ]);
    // every page fills its own sheet, whatever the size of the first one or of the window
    expect(pictures.map(([width]) => width)).toEqual([595, 842, 595]);
    for (const [i, height] of [842, 595, 842].entries())
      expect(Math.abs(pictures[i][1] - height)).toBeLessThanOrEqual(1);
    await expect(page.locator('#print-pages')).toHaveCount(0); // cleaned up afterwards
    await expect(page.getByTestId('print-progress')).toHaveCount(0);
  });

  test('the print buttons do the same as the shortcut', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(2) });
    await pageShown(page, '1 / 2');
    let pictures = 0;
    desktop.whilePrinting = async () => {
      pictures = await page.locator('#print-pages img').count();
    };
    await page.getByTestId('app-menu-bar').getByRole('button', { name: 'ملف', exact: true }).click();
    await page.getByRole('button', { name: 'طباعة المستند' }).click();
    await expect.poll(() => pictures).toBe(2);
    pictures = 0;
    await expect(page.locator('#print-pages')).toHaveCount(0);
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    await page.getByRole('button', { name: 'طباعة', exact: true }).last().click();
    await expect.poll(() => pictures).toBe(2);
    expect(desktop.count('print_window')).toBe(2);
  });

  test('a long document shows its progress and can be cancelled', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(60) });
    await pageShown(page, '1 / 60');
    await page.keyboard.press('Control+p');
    const progress = page.getByTestId('print-progress');
    await expect(progress).toContainText('من 60');
    await progress.getByRole('button', { name: 'إلغاء' }).click();
    await expect(progress).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(desktop.count('print_window')).toBe(0);
    await expect(page.locator('#print-pages')).toHaveCount(0);
  });
});

test.describe('closing the window', () => {
  const lastUnsaved = (desktop: Awaited<ReturnType<typeof startDesktop>>) =>
    desktop.last('set_unsaved_changes')?.args?.unsaved;

  test('the window knows whether there is unsaved work', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    expect(lastUnsaved(desktop)).toBe(false);
    await edit(page);
    await expect.poll(() => lastUnsaved(desktop)).toBe(true);
    await page.keyboard.press('Control+s');
    await expect.poll(() => lastUnsaved(desktop)).toBe(false);
  });

  test('asks once; cancel keeps everything, saving writes the file first', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page);
    await desktop.send('namat:close-requested');
    await desktop.send('namat:close-requested'); // an impatient second click
    await expect(question(page)).toContainText('report.pdf');
    expect(desktop.count('close_question_shown')).toBeGreaterThan(0);
    await page.getByTestId('confirm-cancel').click();
    await expect(question(page)).toHaveCount(0);
    expect(desktop.count('close_window')).toBe(0);
    await expect(dot(page)).toHaveCount(1);

    await desktop.send('namat:close-requested');
    await page.getByTestId('confirm-save').click();
    await expect.poll(() => desktop.count('close_window')).toBe(1);
    const order = desktop.calls.map((c) => c.cmd);
    expect(order.lastIndexOf('save_pdf_overwrite')).toBeLessThan(order.lastIndexOf('close_window'));
    expect(desktop.count('save_pdf_overwrite')).toBe(1);
  });

  test('"save and close" while the file is still being saved waits for it, and writes once', async ({
    page,
  }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page);
    let written = () => {};
    desktop.whileWriting = () => new Promise((resolve) => (written = resolve));
    await page.keyboard.press('Control+s');
    await expect.poll(() => desktop.count('save_pdf_overwrite')).toBe(1);
    await desktop.send('namat:close-requested');
    await page.getByTestId('confirm-save').click();
    await page.waitForTimeout(300);
    expect(desktop.count('close_window')).toBe(0);
    written();
    await expect.poll(() => desktop.count('close_window')).toBe(1);
    expect(desktop.count('save_pdf_overwrite')).toBe(1);
  });

  test('a cancelled save dialog keeps the window open', async ({ page }) => {
    const desktop = await startDesktop(page);
    await page.keyboard.press('Control+n');
    await expect(tabs(page)).toHaveCount(1);
    await edit(page);
    desktop.saveTo = () => null;
    await desktop.send('namat:close-requested');
    await page.getByTestId('confirm-save').click();
    await expect.poll(() => desktop.count('save_file_as')).toBe(1);
    await page.waitForTimeout(300);
    expect(desktop.count('close_window')).toBe(0);
    await expect(dot(page)).toHaveCount(1);
  });

  test('closing without saving lets the changes go for good', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page, 'NOT WANTED');
    await page.waitForTimeout(1800);
    await desktop.send('namat:close-requested');
    await page.getByTestId('confirm-discard').click();
    await expect.poll(() => desktop.count('close_window')).toBe(1);
    expect(desktop.count('save_pdf_overwrite')).toBe(0);

    await desktop.restart();
    await page.getByText('report.pdf').first().click();
    await pageShown(page, '1 / 3');
    await expect(dot(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'أدوات وحفظ' }).first().click();
    await expect(page.locator('input[type=checkbox]').nth(0)).not.toBeChecked();
  });

  test('during a slideshow the question is visible', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await edit(page);
    await page.keyboard.press('F5');
    await expect(page.getByText('الشريحة 1 / 3')).toBeVisible();
    await desktop.send('namat:close-requested');
    await expect(question(page)).toBeVisible();
    await page.getByTestId('confirm-cancel').click(); // nothing covers it
    await expect(question(page)).toHaveCount(0);
  });
});

test.describe('around the window', () => {
  test('web and mail links open outside the app', async ({ page }) => {
    const desktop = await startDesktop(page);
    await page.locator('a[target="_blank"]').first().click();
    await expect.poll(() => desktop.last('open_external')?.args?.url).toBe('https://umarali.cc/');
    expect(page.context().pages()).toHaveLength(1);
    await page.getByRole('button', { name: 'حول البرنامج' }).click();
    await page.getByRole('dialog').getByRole('link').first().click();
    await expect.poll(() => desktop.count('open_external')).toBe(2);
  });

  test("the web view's own menu never shows, the menu of a text box does", async ({ page }) => {
    await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    const isSuppressed = (selector: string) =>
      page.evaluate((s) => {
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        document.querySelector(s)!.dispatchEvent(event);
        return event.defaultPrevented;
      }, selector);
    expect(await isSuppressed('footer')).toBe(true);
    expect(await isSuppressed('a[href]')).toBe(true);
    expect(await isSuppressed('footer input')).toBe(false);
  });

  test('dragging shows where to drop, and a wrong file is explained', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) }, []);
    const overlay = page.getByTestId('drop-overlay');
    await desktop.send('namat:drag', 'over');
    await expect(overlay).toBeVisible();
    await desktop.send('namat:drag', 'left');
    await expect(overlay).toHaveCount(0);

    await desktop.send('namat:drag', 'over');
    await desktop.send('namat:drag', 'dropped');
    await desktop.handOver(FILE);
    await expect(overlay).toHaveCount(0);
    await pageShown(page, '1 / 3');

    await desktop.send('namat:drag', 'refused');
    await expect(overlay).toHaveCount(0);
    await desktop.send('namat:drag', 'nothing');
    await expect(toast(page)).toContainText('ليس ملف PDF');
  });

  test('clearing the recent files asks first', async ({ page }) => {
    const desktop = await startDesktop(page, { [FILE]: await makeSamplePdf(3) });
    await pageShown(page, '1 / 3');
    await page.waitForTimeout(500);
    await page.getByTestId('brand-home').click();
    await page.getByRole('button', { name: 'مسح سجل الملفات الأخيرة' }).click();
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByText('report.pdf').nth(1)).toBeVisible();
    await page.getByRole('button', { name: 'مسح سجل الملفات الأخيرة' }).click();
    await page.getByTestId('confirm-ok').click();
    await expect.poll(() => desktop.last('forget_known_files')?.args?.paths).toBeNull();
    await expect(page.getByRole('button', { name: 'مسح سجل الملفات الأخيرة' })).toHaveCount(0);
  });
});
