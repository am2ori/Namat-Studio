/** Between choosing a document and seeing it, a phone says which one is being opened. */
import fs from 'node:fs';
import { button, expect, LANGS, openFiles, openSample, phoneOf, start, test, type Lang } from './helpers';
import type { Page } from '@playwright/test';

const card = (page: Page) => page.getByTestId('opening-card');
const said = (page: Page) => page.getByTestId('opening-announcement');
const state = (page: Page) => page.getByTestId('save-state');
const toast = (page: Page) => page.getByTestId('toast');
const title = (page: Page) => page.getByTestId('document-name');
const openButton = (page: Page) => page.getByRole('button', { name: 'Open a file', exact: true });

/** Something that waits until the test lets it go. */
function held() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}

/** The picker is open, and the native side is taking in what was chosen. */
async function choosing(page: Page, name: string) {
  const phone = phoneOf(page);
  const pick = held();
  phone.holds.pick = pick.promise;
  await openButton(page).click();
  await expect.poll(() => phone.calls).toContain('pick');
  await phone.coming(name);
  return () => {
    delete phone.holds.pick;
    pick.release();
  };
}

const sayings: Record<Lang, string> = { en: 'Opening…', ar: 'جارٍ الفتح…' };

test('nothing is said before 300 ms have passed', async ({ page }) => {
  await page.clock.install();
  await start(page, 'en');
  await page.clock.pauseAt(Date.now() + 60_000); // from here the test moves the clock
  await choosing(page, 'far.pdf');
  await page.clock.runFor(250);
  await expect(card(page)).toHaveCount(0);
  await page.clock.runFor(100);
  await expect(card(page)).toContainText('far.pdf');
});

for (const lang of LANGS) {
  for (const width of [390, 834]) {
    test(`a slow choice says which document is coming (${lang}, ${width} wide, large text)`, async ({
      page,
      samples,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await start(page, lang, 2);
      const phone = phoneOf(page);
      const pick = held();
      phone.holds.pick = pick.promise;
      const name = 'a-very-long-name-of-a-report-that-came-from-a-cloud-drive-last-week.pdf';
      phone.next = [{ name, bytes: samples[lang] }];
      await page
        .getByRole('button', { name: lang === 'ar' ? 'فتح ملف' : 'Open a file', exact: true })
        .click();
      await expect.poll(() => phone.calls).toContain('pick');
      await phone.coming(name);
      await expect(card(page)).toContainText(name);
      await expect(card(page)).toContainText(sayings[lang]);
      await expect(said(page)).toHaveText(`${sayings[lang]} ${name}`);
      // Not "no files yet" while one is on its way.
      await expect(page.getByText(lang === 'ar' ? 'لا توجد ملفات بعد' : 'No files yet')).toHaveCount(0);
      const box = (await card(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      pick.release();
      await page.getByTestId('page-chip').waitFor();
      await expect(said(page)).toHaveText('');
      await expect(state(page)).not.toHaveText(sayings[lang]);
    });
  }
}

test('the question at every start, whether a document waits, is not announced', async ({ page }) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const waiting = held();
  await start(page, 'en', 1, { holds: { takeWaiting: waiting.promise } });
  const phone = phoneOf(page);
  await expect.poll(() => phone.calls).toContain('takeWaiting');
  await page.clock.runFor(600);
  await expect(card(page)).toHaveCount(0);
  delete phone.holds.takeWaiting;
  waiting.release(); // nothing waited
  await page.clock.runFor(2000);
  await expect(card(page)).toHaveCount(0);
  await expect(said(page)).toHaveText('');
});

test('a question that takes long is said, and so is the document it answers with', async ({
  page,
  samples,
}) => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  const waiting = held();
  const reads = held();
  await start(page, 'en', 1, { holds: { takeWaiting: waiting.promise } });
  const phone = phoneOf(page);
  await expect.poll(() => phone.calls).toContain('takeWaiting');
  await page.clock.runFor(2000);
  await expect(card(page)).toContainText('Opening…');
  phone.waiting = [{ name: 'late.pdf', bytes: samples.en }];
  phone.holdReads = reads.promise;
  delete phone.holds.takeWaiting;
  waiting.release();
  await expect(card(page)).toContainText('late.pdf');
  phone.holdReads = null;
  reads.release();
  await page.clock.resume();
  await expect(title(page)).toHaveText('late');
});

test('a save that is running is said before another document that comes in', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'first.pdf');
  await button(page, 'Fill & sign', 'Fill & sign', 'en').click();
  await button(page, 'Check mark', 'Check mark', 'en').click();
  await button(page, 'Done', 'Done', 'en').click();
  const save = held();
  phone.holds.overwrite = save.promise;
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(state(page)).toHaveText('Saving…');
  await phone.coming('second.pdf');
  await expect(said(page)).toHaveText('Opening… second.pdf');
  await expect(state(page)).toHaveText('Saving…');
  delete phone.holds.overwrite;
  save.release();
  await expect(state(page)).toHaveText('Opening…');
});

test('the sign stands still when less motion is asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page, 'en');
  await choosing(page, 'far.pdf');
  await expect(card(page).locator('svg')).toHaveCSS('animation-name', 'none');
});

test('it ends when the person goes back, or nothing can be read', async ({ page, errors }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  let arrive = await choosing(page, 'far.pdf');
  await expect(card(page)).toBeVisible();
  arrive(); // nothing was chosen after all
  await expect(card(page)).toHaveCount(0);

  phone.nextFailed = ['torn.pdf'];
  arrive = await choosing(page, 'torn.pdf');
  await expect(card(page)).toContainText('torn.pdf');
  arrive();
  await expect(toast(page)).toContainText('torn.pdf');
  await expect(card(page)).toHaveCount(0);

  phone.faults.pick = 'UNREADABLE';
  arrive = await choosing(page, 'lost.pdf');
  await expect(card(page)).toBeVisible();
  arrive();
  await expect(card(page)).toHaveCount(0);
  errors.length = 0; // the app writes these to the console
});

test('it ends for a broken file, a copy that is gone, and a password that is not given', async ({
  page,
  samples,
  errors,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const reads = held();
  phone.holdReads = reads.promise;
  await openFiles(page, 'en', [{ name: 'broken.pdf', bytes: Buffer.from('not a PDF at all') }]);
  await expect(card(page)).toContainText('broken.pdf');
  phone.holdReads = null;
  reads.release();
  await expect(toast(page)).toContainText('broken.pdf');
  await expect(card(page)).toHaveCount(0);

  phone.gone = true;
  const arrive = await choosing(page, 'gone.pdf');
  phone.next = [{ name: 'gone.pdf', bytes: samples.en }];
  await expect(card(page)).toBeVisible();
  arrive();
  await expect(toast(page)).toContainText('gone.pdf');
  await expect(card(page)).toHaveCount(0);
  phone.gone = false;

  const locked = fs.readFileSync('tests/fixtures/password-protected.pdf');
  await openFiles(page, 'en', [{ name: 'locked.pdf', bytes: locked }]);
  const dialog = page.getByTestId('password-modal');
  await dialog.getByTestId('password-input').fill('wrong');
  await dialog.getByTestId('password-submit').click();
  await expect(page.getByTestId('password-error')).toBeVisible();
  await expect(card(page)).toContainText('locked.pdf');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
  errors.length = 0;
});

test('a document sent to the app is named while it comes, over an open one too', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await phone.coming('sent.pdf');
  await expect(card(page)).toContainText('sent.pdf');
  await phone.send([], ['sent.pdf']);
  await expect(card(page)).toHaveCount(0);

  await openSample(page, 'en', samples, 'first.pdf');
  await phone.coming('second.pdf');
  await expect(state(page)).toHaveText('Opening…');
  await expect(said(page)).toHaveText('Opening… second.pdf');
  await expect(title(page)).toHaveText('first');
  await phone.send([{ name: 'second.pdf', bytes: samples.en }]);
  await expect(title(page)).toHaveText('second');
  await expect(state(page)).toHaveText('Nothing to save');
  await expect(said(page)).toHaveText('');
});

test('what waited when the app started, and a file of last time, say so too', async ({ page, samples }) => {
  const waiting = held();
  await start(page, 'en', 1, { holds: { takeWaiting: waiting.promise } });
  const phone = phoneOf(page);
  await expect(card(page)).toContainText('Opening…');
  delete phone.holds.takeWaiting;
  waiting.release();
  await expect(card(page)).toHaveCount(0);

  await openSample(page, 'en', samples, 'kept.pdf');
  await page.getByRole('button', { name: 'Back to files' }).click();
  await phone.newPage();
  const reopen = held();
  phone.holds.reopen = reopen.promise;
  await page.getByRole('button', { name: /^kept\.pdf/ }).click();
  await expect(card(page)).toContainText('kept.pdf');
  delete phone.holds.reopen;
  reopen.release();
  await expect(title(page)).toHaveText('kept');
  await expect(state(page)).toHaveText('Nothing to save');
});

test('another file can be asked for while one opens; they open in turn', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  const reads = held();
  phone.holdReads = reads.promise;
  await openFiles(page, 'en', [
    { name: 'one.pdf', bytes: samples.en },
    { name: 'two.pdf', bytes: samples.en },
  ]);
  await expect(card(page)).toContainText('one.pdf');
  phone.next = [{ name: 'three.pdf', bytes: samples.en }];
  await openButton(page).click();
  await expect.poll(() => phone.calls.filter((call) => call === 'pick')).toHaveLength(2);
  await expect(card(page)).toContainText('one.pdf');
  phone.holdReads = null;
  reads.release();
  await expect(title(page)).toHaveText('three');
  await expect(state(page)).toHaveText('Nothing to save');
});
