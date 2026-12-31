/** Every function of the app, used through the phone interface, with its result checked. */
import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import {
  button,
  drawn,
  expect,
  inArea,
  marks,
  openFiles,
  openSample,
  phoneOf,
  start,
  test,
  touch,
  type Lang,
} from './helpers';

const lang: Lang = 'en';
const press = (page: Page, name: string) => button(page, name, name, lang).click();

/** What the app handed to the phone: the file it saved or shared. */
async function downloaded(page: Page, act: () => Promise<unknown>): Promise<{ bytes: Buffer; name: string }> {
  const phone = phoneOf(page);
  const before = phone.saved.length + phone.shared.length;
  const [saved, shared] = [phone.saved.length, phone.shared.length];
  await act();
  await expect.poll(() => phone.saved.length + phone.shared.length).toBeGreaterThan(before);
  return phone.saved.length > saved ? phone.saved.at(-1)! : phone.shared[shared];
}
const pageCount = async (bytes: Buffer) => (await PDFDocument.load(bytes)).getPageCount();
const toast = (page: Page, text: RegExp) => expect(page.getByTestId('toast')).toContainText(text);
const saveState = (page: Page) => page.getByTestId('save-state');

async function drawBox(page: Page, from = [0.3, 0.4], to = [0.7, 0.6]) {
  const a = await inArea(page, from[0], from[1]);
  const b = await inArea(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

test('open by touch, a blank document, recent files', async ({ page, samples }) => {
  await start(page, lang);
  phoneOf(page).next = [{ name: 'minutes.pdf', bytes: samples.en }];
  await button(page, '', 'Open a file', lang).tap();
  await drawn(page);
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');

  await press(page, 'Back to files');
  await button(page, '', 'New blank document', lang).tap();
  await expect(page.getByRole('toolbar', { name: 'Editing tools' })).toBeVisible();
  await press(page, 'Done');
  await expect(page.getByTestId('page-chip')).toContainText('1 / 1');
  await press(page, 'Back to files');
  await expect(page.locator('main li')).toHaveCount(2);

  await page.getByRole('button', { name: /minutes\.pdf .*4 pages/ }).click();
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');
  await press(page, 'Back to files');

  await press(page, 'Options for New-Blank-Document.pdf');
  await press(page, 'Remove from the list');
  await expect(page.locator('main li')).toHaveCount(1);
  await press(page, 'Options for minutes.pdf');
  await press(page, 'Clear the whole list');
  await page.getByTestId('confirm-ok').click();
  await expect(page.locator('main li')).toHaveCount(0);
});

test('reading: search, go to page, outline, the ways of showing a page, lock', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  const chip = page.getByTestId('page-chip');

  await press(page, 'Search');
  await page.getByRole('searchbox').fill('Nora');
  await expect(page.getByTestId('search-counter')).toHaveText('1 of 16');
  await press(page, 'Next result');
  await expect(page.getByTestId('search-counter')).toHaveText('2 of 16');
  await press(page, 'Previous result');
  await expect(page.getByTestId('search-counter')).toHaveText('1 of 16');
  await press(page, 'All results');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Page 3/ })
    .first()
    .click();
  await expect(chip).toContainText('3 / 4');
  await press(page, 'Close search');

  await chip.focus();
  await page.keyboard.press('Enter');
  await page.getByLabel(/Page number/).fill('2');
  await press(page, 'Go');
  await expect(chip).toContainText('2 / 4');

  await press(page, 'More');
  await press(page, 'Outline');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Minutes — 4/ })
    .first()
    .click();
  await expect(chip).toContainText('4 / 4');

  const width = async () => (await page.locator('[data-page-number]').first().boundingBox())!.width;
  const fitted = await width();
  await press(page, 'More');
  await page.getByRole('button', { name: 'Zoom in' }).focus(); // two fingers on a screen, this for a keyboard
  await page.keyboard.press('Enter');
  await expect.poll(width).toBeGreaterThan(fitted * 1.15);
  await page.getByRole('button', { name: 'Zoom out' }).focus();
  await page.keyboard.press('Enter');
  await press(page, 'Fit width');
  await expect.poll(width).toBeCloseTo(fitted, -1);
  await press(page, 'More');
  await press(page, 'Fit page');
  await expect
    .poll(async () => (await page.locator('[data-page-number]').first().boundingBox())!.height)
    .toBeLessThan((await page.getByTestId('reading-area').boundingBox())!.height);

  await press(page, 'More');
  await press(page, 'Page by page');
  await press(page, 'Close');
  await expect(page.locator('[data-page-number]')).toHaveCount(1);
  await press(page, 'Previous page');
  await expect(chip).toContainText('3 / 4');
  await press(page, 'Next page');
  await expect(chip).toContainText('4 / 4');
  await press(page, 'More');
  await press(page, 'Two pages');
  await expect(page.locator('[data-page-number]')).toHaveCount(2);
  await press(page, 'Continuous');
  await expect(page.locator('[data-page-number]')).toHaveCount(4);

  await page.getByRole('switch', { name: 'Night paper' }).click();
  await expect(page.locator('[data-page-number="1"] canvas')).toHaveClass(/invert/);
  await page.getByRole('switch', { name: 'Lock as read-only' }).click();
  await press(page, 'Close');
  for (const name of ['Comment', 'Fill & sign', 'Pages'])
    await expect(button(page, name, name, lang)).toBeDisabled();
});

test('comment tools, the chosen mark, undo, save and open again', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  await expect(saveState(page)).toHaveText('Nothing to save');
  await press(page, 'Comment');

  let count = 0;
  for (const tool of ['Highlight', 'Pen', 'Box', 'Circle', 'Arrow', 'Cover']) {
    await press(page, tool);
    await drawBox(page, [0.2, 0.15 + count * 0.1], [0.6, 0.2 + count * 0.1]);
    count += 1;
    await expect(marks(page)).toHaveCount(count);
    if (tool === 'Highlight' || tool === 'Pen')
      await expect(button(page, '', tool, lang)).toHaveAttribute('aria-pressed', 'true');
  }
  for (const [tool, words] of [
    ['Note', 'bring the seed'],
    ['Text', 'agreed'],
  ]) {
    await press(page, tool);
    const at = await inArea(page, tool === 'Note' ? 0.85 : 0.5, tool === 'Note' ? 0.78 : 0.06);
    await page.touchscreen.tap(at.x, at.y);
    await page.getByRole('dialog').getByRole('textbox').fill(words);
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
    count += 1;
    await expect(marks(page)).toHaveCount(count);
    await expect(marks(page).last()).toContainText(words);
  }

  // The chosen mark: the text just written.
  const mark = marks(page).last();
  const bar = page.getByRole('toolbar', { name: 'Options of the chosen item' });
  await expect(bar).toBeVisible();
  const words = mark.getByText('agreed');
  const size = () => words.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const before = await size();
  await bar.getByRole('button', { name: 'Larger text' }).click();
  await expect.poll(size).toBeGreaterThan(before);
  await bar.getByRole('button', { name: 'Smaller text' }).click();
  await expect.poll(size).toBeCloseTo(before, 1);
  const colour = () => words.evaluate((e) => getComputedStyle(e).color);
  const first = await colour();
  await bar.getByRole('button', { name: 'Change colour' }).click();
  await expect.poll(colour).not.toBe(first);
  await bar.getByRole('button', { name: 'Edit text' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('agreed by all');
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await expect(mark).toContainText('agreed by all');
  await bar.getByRole('button', { name: 'Duplicate' }).click();
  await expect(marks(page)).toHaveCount(count + 1);
  await bar.getByRole('button', { name: 'Delete' }).click();
  await expect(marks(page)).toHaveCount(count);
  await press(page, 'Undo');
  await expect(marks(page)).toHaveCount(count + 1);
  await press(page, 'Redo');
  await expect(marks(page)).toHaveCount(count);

  await press(page, 'Done');
  await expect(saveState(page)).toHaveText('Unsaved changes');
  const saved = await downloaded(page, () => page.getByRole('button', { name: /^Save/ }).click());
  await toast(page, /Saved into the file you opened/);
  await expect(saveState(page)).toHaveText('Nothing to save');
  expect(await pageCount(saved.bytes)).toBe(4);
  await openFiles(page, lang, [{ name: 'again.pdf', bytes: saved.bytes }]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('again');
  await drawn(page);
  await expect(marks(page)).toHaveCount(count);
});

test('fill and sign: signature, stamps, picture, marks, form fields', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  await press(page, 'Fill & sign');

  await press(page, 'Signature');
  const pad = page.getByRole('img', { name: 'Draw your signature here' });
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 60, { steps: 5 });
  await page.mouse.up();
  // Closing keeps the drawing.
  await press(page, 'Close');
  await press(page, 'Signature');
  await press(page, 'Place signature on the page');
  await expect(marks(page)).toHaveCount(1);

  await press(page, 'Signature');
  await press(page, 'Place saved signature 1');
  await expect(marks(page)).toHaveCount(2);
  await press(page, 'Signature');
  await press(page, 'Type name');
  await page.getByLabel('Your name').fill('Nora Hale');
  await press(page, 'Place signature on the page');
  await expect(marks(page)).toHaveCount(3);
  await press(page, 'Signature');
  await press(page, 'Delete saved signature 1');
  await expect(page.getByRole('list', { name: 'Saved signatures' }).getByRole('listitem')).toHaveCount(1);
  // Pictures come from the native part's picker: both ways to a picture are offered (tried in native.spec.ts).
  await expect(button(page, '', 'Picture', lang)).toHaveCount(1);
  await press(page, 'Close');
  await expect(button(page, '', 'Image', lang)).toHaveCount(1);

  await press(page, 'Stamp');
  await page.getByRole('button', { name: /APPROVED/ }).click();
  await expect(marks(page)).toHaveCount(4);
  await press(page, 'Stamp');
  await page.getByLabel('Title').fill('Seen');
  await press(page, 'Place stamp');
  await expect(marks(page)).toHaveCount(5);
  for (const name of ['Check mark', 'Cross mark', 'Date']) await press(page, name);
  await expect(marks(page)).toHaveCount(8);
  await expect(page.getByTestId('reading-area')).toContainText('✓');
  await press(page, 'Done');

  await press(page, 'More');
  await press(page, 'Form fields');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('textbox').fill('Amira Sand');
  await sheet.getByRole('switch', { name: /accepted/ }).click();
  await expect(page.locator('[data-page-number="1"] input')).toHaveValue('Amira Sand');
  await expect(
    page.locator('[data-page-number="1"] button[aria-pressed], [data-page-number="1"] button')
  ).toContainText(['✓']);
  await sheet.getByRole('button', { name: 'Clear all fields' }).click();
  await expect(page.locator('[data-page-number="1"] input')).toHaveValue('');
});

test('pages: select, turn, copy, move, delete, add, merge, extract, drag', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  await press(page, 'Pages');
  const cards = page.locator('[data-page-card]');
  await expect(cards).toHaveCount(4);
  const card = (n: number) => button(page, '', `Page ${n}`, lang);
  const picture = (n: number) => cards.nth(n - 1).locator('img');
  await expect(picture(1)).toBeVisible();

  await press(page, 'Select pages');
  await card(2).click();
  // A turned page lies on its side.
  const lying = () =>
    picture(2)
      .evaluate((i: HTMLImageElement) => (i.naturalWidth > i.naturalHeight ? 'sideways' : 'upright'))
      .catch(() => '');
  await press(page, 'Turn right');
  await expect.poll(lying).toBe('sideways');
  await press(page, 'Turn left');
  await expect.poll(lying).toBe('upright');
  await press(page, 'Duplicate');
  await expect(cards).toHaveCount(5);
  await card(1).click();
  await press(page, 'Later');
  await expect(page.getByTestId('toast')).toContainText(/Moved page 1/);
  await press(page, 'Earlier');
  await expect(page.getByTestId('toast')).toContainText(/Moved page 2/);
  await press(page, 'Delete');
  await expect(cards).toHaveCount(4);
  await press(page, 'Select all');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Selected: 4');
  await press(page, 'Select all');
  await card(3).click();
  await card(4).click();
  const extracted = await downloaded(page, () => press(page, 'Extract'));
  expect(await pageCount(extracted.bytes)).toBe(2);
  await press(page, 'End selecting');

  await press(page, 'Blank page');
  await expect(cards).toHaveCount(5);
  await press(page, 'Select pages');
  await card(1).click();
  await press(page, 'Blank after');
  await expect(cards).toHaveCount(6);
  await press(page, 'End selecting');
  await press(page, 'Undo');
  await expect(cards).toHaveCount(5);
  phoneOf(page).next = [{ name: 'more.pdf', bytes: samples.en }];
  await press(page, 'Merge a file');
  await expect(cards).toHaveCount(9);
  await press(page, 'Rotate all');
  await expect(page.getByTestId('toast')).toContainText(/Rotated all/);
  await press(page, 'Undo');
  await press(page, 'Undo');
  await expect(cards).toHaveCount(5);

  // Press and hold, then drag page 1 onto page 3, with a real finger.
  const finger = await touch(page);
  const from = (await card(1).boundingBox())!;
  const to = (await card(3).boundingBox())!;
  await finger.send('touchStart', [{ x: from.x + 30, y: from.y + 30 }]);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Selected: 1');
  for (let i = 1; i <= 6; i++)
    await finger.send('touchMove', [
      { x: from.x + 30 + ((to.x - from.x) * i) / 6, y: from.y + 30 + ((to.y - from.y) * i) / 6 },
    ]);
  await finger.send('touchEnd', []);
  await expect(page.getByTestId('toast')).toContainText(/Moved page 1 to 3/);

  await press(page, 'Done');
});

test('tools: watermark, numbers, details, smaller, password, extract, export, print, share', async ({
  page,
  samples,
}) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  const tool = async (name: string) => {
    await press(page, 'Tools');
    await press(page, name);
  };
  const closeAll = async () => {
    while (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
  };

  await tool('Watermark');
  await press(page, 'CONFIDENTIAL');
  await expect(page.locator('[data-page-number="1"]')).toContainText('CONFIDENTIAL');
  await closeAll();
  await tool('Page numbers');
  await press(page, '1 / 5');
  await expect(page.locator('[data-page-number="1"]')).toContainText('1 / 4');
  await closeAll();
  await tool('Document details');
  await page.getByLabel('Title').fill('Garden records');
  await closeAll();

  await tool('Extract pages');
  await page.getByLabel(/Pages or ranges/).fill('2-3');
  const part = await downloaded(page, () => press(page, 'Extract into a new file'));
  expect(await pageCount(part.bytes)).toBe(2);
  await closeAll();

  await tool('Password-protected copy');
  await page.getByLabel(/Password \(/).fill('seedling');
  const locked = await downloaded(page, () => press(page, 'Save protected copy'));
  await expect(PDFDocument.load(locked.bytes)).rejects.toThrow('encrypted');
  expect((await PDFDocument.load(locked.bytes, { password: 'seedling' })).getPageCount()).toBe(4);
  await closeAll();

  await tool('Smaller file');
  await press(page, 'Compress and save');
  await expect(page.getByTestId('compress-status')).toContainText(/already light|→/);
  await closeAll();

  for (const [row, pages, ending] of [
    ['Save as…', 4, '.pdf'],
    ['Modified copy', 4, '-modified.pdf'],
    ['Final flattened copy', 4, '-flattened.pdf'],
  ] as const) {
    await tool('Export');
    const file = await downloaded(page, () => press(page, row));
    expect(file.name.endsWith(ending), `${row}: ${file.name}`).toBe(true);
    expect(await pageCount(file.bytes)).toBe(pages);
    if (row === 'Save as…') expect((await PDFDocument.load(file.bytes)).getTitle()).toBe('Garden records');
  }
  await tool('Export');
  const image = await downloaded(page, () => press(page, 'Page as picture'));
  expect(image.bytes.subarray(1, 4).toString()).toBe('PNG');

  await press(page, 'Tools');
  await press(page, 'Print');
  await expect.poll(() => phoneOf(page).printed.length).toBe(1);

  const shared = await downloaded(page, () => press(page, 'Share'));
  expect(await pageCount(shared.bytes)).toBe(4);
});

test('several documents: switch, close, and nothing unsaved is lost', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples, 'first.pdf');
  await openSample(page, lang, { ...samples, en: samples.ar }, 'second.pdf');
  await openSample(page, lang, samples, 'third.pdf');
  const title = page.getByRole('heading', { level: 1 });
  await expect(page.getByTestId('document-count')).toHaveText('3');
  await title.getByRole('button').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^first\.pdf/ })
    .click();
  await expect(title).toContainText('first');

  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Done');
  await title.getByRole('button').click();
  await press(page, 'Close the other documents');
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(1);
  await press(page, 'Close document');
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-cancel').click();
  await expect(marks(page)).toHaveCount(1);
  await title.getByRole('button').click();
  await press(page, 'Close first.pdf');
  const saved = await downloaded(page, () => page.getByTestId('confirm-save').click());
  expect(await pageCount(saved.bytes)).toBe(4);
  await expect(button(page, '', 'Open a file', lang)).toBeVisible();
});

test('a file with a password', async ({ page }) => {
  await start(page, lang);
  const locked = fs.readFileSync('tests/fixtures/password-protected.pdf');
  await openFiles(page, lang, [{ name: 'password-protected.pdf', bytes: locked }]);
  const dialog = page.getByTestId('password-modal');
  await dialog.getByTestId('password-input').fill('wrong');
  await dialog.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-error')).toBeVisible();
  await dialog.getByTestId('password-input').fill('namat123');
  await dialog.getByTestId('password-submit').click();
  await expect(page.getByTestId('page-chip')).toContainText('1 / 2');
});

test('copy text, settings, about, and the slideshow', async ({ page, samples, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await start(page, lang);
  await openSample(page, lang, samples);
  await press(page, 'More');
  await press(page, 'Copy text');
  await page.getByRole('group', { name: 'Copy text' }).getByRole('button', { name: 'Copy text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Garden Club Minutes');
  await page.keyboard.press('Escape');

  await press(page, 'Settings');
  await press(page, 'العربية');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await press(page, 'داكن');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await press(page, 'English');
  await press(page, 'Light');
  await page.getByRole('button', { name: /^About/ }).click();
  await expect(page.getByRole('dialog').last()).toContainText('Version');
  await page.keyboard.press('Escape');
  await press(page, 'Licences');
  await page.getByRole('button', { name: /^PDF\.js Apache/ }).click();
  await expect(page.getByRole('dialog').last()).toContainText('Apache License');
  await page.keyboard.press('Escape');
  await press(page, 'Privacy policy');
  await expect(page.getByRole('dialog').last()).toContainText('Nothing leaves your device');
  await page.keyboard.press('Escape');
  await press(page, 'Support');
  await expect(page.getByRole('dialog').last().getByRole('link')).toBeVisible();
  while (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');

  await press(page, 'More');
  await press(page, 'Presentation');
  const show = page.getByTestId('slideshow-controls');
  const at = show.getByRole('status');
  await expect(at).toHaveText('1 / 4');
  await press(page, 'Next page');
  await expect(at).toHaveText('2 / 4');
  await press(page, 'Previous page');
  await press(page, 'Page pictures');
  await press(page, 'Page 3');
  await expect(at).toHaveText('3 / 4');
  for (const name of ['Laser pointer', 'Pen on the slide']) {
    await press(page, name);
    await expect(button(page, '', name, lang)).toHaveAttribute('aria-pressed', 'true');
  }
  const slide = (await page.getByRole('region', { name: 'Slide' }).locator('> div').boundingBox())!;
  await page.mouse.move(slide.x + 80, slide.y + 80);
  await page.mouse.down();
  await page.mouse.move(slide.x + 200, slide.y + 140, { steps: 5 });
  await page.mouse.up();
  await press(page, 'Clear the pen on this slide');
  await expect(button(page, '', 'Clear the pen on this slide', lang)).toHaveCount(0);
  await page.getByLabel('Time per slide').selectOption('5');
  await press(page, 'Play automatically');
  await expect(at).toHaveText('4 / 4', { timeout: 8000 });
  await press(page, 'Play automatically');
  await press(page, 'Black screen');
  await page.getByText('Tap to return to the slide').click();
  await press(page, 'Zoom in');
  await press(page, 'Fit page');
  await press(page, 'Close');
  await expect(show).toHaveCount(0);
});

test('the sample document, a mouse on the page, and focus into and out of sheets', async ({
  page,
  samples,
}) => {
  await start(page, lang);
  await press(page, 'Settings');
  await press(page, 'Open a sample document');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sample-Interactive-Form');
  await openSample(page, lang, samples);

  // The keyboard's focus goes into a sheet, stays there, and comes back to what opened it.
  const tools = button(page, '', 'Tools', lang);
  await tools.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog');
  const inside = () => sheet.evaluate((d) => d.contains(document.activeElement));
  await expect.poll(inside).toBe(true);
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  expect(await inside()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(tools).toBeFocused();

  // A hardware keyboard keeps the desktop's shortcuts.
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');

  // Also when both keys are pressed before the screen is drawn again: the sheet's end does not take the focus back.
  await tools.click();
  await expect.poll(inside).toBe(true);
  await page.evaluate(async () => {
    const press = (key: string, ctrlKey = false) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key,
          code: key === 'f' ? 'KeyF' : key,
          ctrlKey,
          bubbles: true,
          cancelable: true,
        })
      );
    press('Escape');
    await Promise.resolve();
    press('f', true);
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
  });
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');

  const at = await inArea(page, 0.9, 0.5);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.getByRole('dialog', { name: 'Options for this place' })).toBeVisible();
});

test('turning, copying and deleting several pages are one undo step each', async ({ page, samples }) => {
  await start(page, lang);
  await openSample(page, lang, samples);
  await press(page, 'Fill & sign');
  await press(page, 'Check mark'); // a mark on page 1, which has to stay with its page
  await press(page, 'Done');
  await press(page, 'Pages');
  const cards = page.locator('[data-page-card]');
  const lying = () =>
    cards
      .locator('img')
      .evaluateAll((all) =>
        all
          .map((i) =>
            (i as HTMLImageElement).naturalWidth > (i as HTMLImageElement).naturalHeight ? 'w' : 'h'
          )
          .join('')
      );
  await expect.poll(lying).toBe('hhhh');
  await press(page, 'Select pages');
  await button(page, '', 'Page 2', lang).click();
  await button(page, '', 'Page 3', lang).click();

  await press(page, 'Turn right');
  await expect.poll(lying).toBe('hwwh');
  await press(page, 'Undo');
  await expect.poll(lying).toBe('hhhh');
  await expect(button(page, '', 'Undo', lang)).toBeEnabled(); // only the mark is left to undo

  await press(page, 'Duplicate');
  await expect(cards).toHaveCount(6);
  await press(page, 'Undo');
  await expect(cards).toHaveCount(4);

  await button(page, '', 'Page 2', lang).click();
  await button(page, '', 'Page 3', lang).click();
  await press(page, 'Delete');
  await expect(cards).toHaveCount(2);
  await press(page, 'Undo');
  await expect(cards).toHaveCount(4);
  // The next undo takes back the mark: no half-done step lay between.
  await press(page, 'Undo');
  await expect(button(page, '', 'Undo', lang)).toBeDisabled();
});
