/** What only a phone can do or get wrong, through the stand-in for the native part. */
import { PDFDocument } from 'pdf-lib';
import { attachEditableMetadataToPdf, extractEditablePdfState } from '../../src/services/editablePdf';
import { SECRET, withGps } from '../gpsPicture';
import { button, expect, marks, openFiles, openSample, phoneOf, start, test } from './helpers';
import type { Page } from '@playwright/test';

const press = (page: Page, name: string) => button(page, name, name, 'en').click();
const change = async (page: Page) => {
  await press(page, 'Fill & sign');
  await press(page, 'Check mark');
  await press(page, 'Done');
};
const save = (page: Page) => page.getByRole('button', { name: /^Save/ }).click();
const state = (page: Page) => page.getByTestId('save-state');
const toast = (page: Page) => page.getByTestId('toast');

test('save writes into the file, or asks for a place when it may not', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await change(page);
  await save(page);
  await expect(toast(page)).toContainText('Saved into the file you opened');
  expect(phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  expect((await PDFDocument.load(phone.saved[0].bytes)).getPageCount()).toBe(4);

  phone.faults.overwrite = 'not-writable';
  await change(page);
  await save(page);
  await expect.poll(() => phone.saved.map((s) => s.how)).toEqual(['overwrite', 'saveAs']);
  await expect(state(page)).toHaveText('Saved');
});

test('a slow save says so, the document stays usable, and what is changed meanwhile stays unsaved', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await change(page);
  let confirm = () => {};
  phone.holds.overwrite = new Promise<void>((resolve) => (confirm = resolve));
  await save(page);
  await expect(state(page)).toHaveText('Saving…');
  await expect(page.getByTestId('saving-announcement')).toHaveText('Saving…');
  await change(page);
  await expect(marks(page)).toHaveCount(2);
  confirm();
  await expect(toast(page)).toContainText('Saved into the file you opened');
  await expect(state(page)).toHaveText('Unsaved changes');
  await expect(page.getByTestId('saving-announcement')).toHaveText('');
  const first = (await extractEditablePdfState(new Uint8Array(phone.saved[0].bytes)))!;
  expect(first.envelope.annotations).toHaveLength(1);
  await save(page);
  await expect(state(page)).toHaveText('Saved');
});

test('a save that is not confirmed yet is no error, and the document stays unsaved', async ({
  page,
  samples,
  errors,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await change(page);
  phone.faults.overwrite = 'UNCONFIRMED';
  await save(page);
  await expect(toast(page)).toHaveText('Not confirmed yet. Your changes are kept here.');
  await expect(toast(page)).not.toHaveAttribute('data-tone', 'problem');
  await expect(state(page)).toHaveText('Unsaved changes');
  expect(phone.saved).toEqual([]);
  errors.length = 0; // the app writes it to the console
});

for (const fault of ['NO_SPACE', 'NO_ACCESS', 'cancelled']) {
  test(`a save that ends in ${fault} leaves the changes marked as not saved`, async ({
    page,
    samples,
    errors,
  }) => {
    await start(page, 'en');
    const phone = phoneOf(page);
    await openSample(page, 'en', samples);
    await change(page);
    phone.faults.overwrite = fault === 'cancelled' ? 'not-writable' : fault;
    if (fault === 'cancelled') phone.faults.saveAs = 'cancelled';
    await save(page);
    if (fault !== 'cancelled') await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
    await expect(state(page)).toHaveText('Unsaved changes');
    await expect(marks(page)).toHaveCount(1);
    expect(phone.saved).toEqual([]);
    errors.length = 0; // the app writes the refusal to the console, as it should
  });
}

test('documents sent from other apps open, also the one that started the app', async ({ page, samples }) => {
  await start(page, 'en', 1, { waiting: [{ name: 'sent-first.pdf', bytes: samples.en }] });
  const phone = phoneOf(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('sent-first');
  await phone.send([{ name: 'sent-later.pdf', bytes: samples.ar }]);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('sent-later');
  await expect(page.getByTestId('document-count')).toHaveText('2');
  await phone.send([], ['broken.pdf']);
  await expect(toast(page)).toContainText('broken.pdf');
});

test('going back from the picker, and a file that cannot be read', async ({ page, errors }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openFiles(page, 'en', []);
  await expect(button(page, '', 'Open a file', 'en')).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
  phone.faults.pick = 'UNREADABLE';
  await openFiles(page, 'en', []);
  await expect(toast(page)).toHaveAttribute('data-tone', 'problem');
  errors.length = 0;
});

test('a recent file is opened again from where it is', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'kept.pdf');
  await press(page, 'Back to files');
  await expect(page.locator('main li img')).toBeVisible(); // the entry is written
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');
  await change(page);
  await save(page);
  await expect.poll(() => phone.saved.map((s) => s.how)).toEqual(['overwrite']);
});

test('a photo in a document saved before is gone from the next save', async ({ page }) => {
  // Adding a picture needs the native picker, which the app does not offer yet: this is the other way in.
  await start(page, 'en');
  const phone = phoneOf(page);
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    canvas.getContext('2d')!.fillRect(0, 0, 40, 20);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const doc = await PDFDocument.create();
  doc.addPage([400, 500]);
  await attachEditableMetadataToPdf(
    doc,
    [
      {
        id: 'old',
        pageNumber: 1,
        type: 'image',
        x: 0.2,
        y: 0.2,
        width: 0.3,
        height: 0.3,
        color: '#000000',
        opacity: 1,
        strokeWidth: 1,
        fontSize: 16,
        imageDataUrl: `data:image/jpeg;base64,${withGps(Buffer.from(jpeg, 'base64')).toString('base64')}`,
        createdAt: 1,
      },
    ],
    [],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'numeric' },
    { title: 't', author: '', subject: '', keywords: '' }
  );
  phone.next = [{ name: 'old.pdf', bytes: Buffer.from(await doc.save()) }];
  await button(page, '', 'Open a file', 'en').click();
  await expect(marks(page)).toHaveCount(1);
  await save(page);
  await expect.poll(() => phone.saved.length).toBe(1);
  const state = (await extractEditablePdfState(new Uint8Array(phone.saved[0].bytes)))!;
  const picture = Buffer.from(state.envelope.annotations[0].imageDataUrl!.split(',')[1], 'base64');
  expect(picture.includes(SECRET)).toBe(false);
  expect(phone.saved[0].bytes.includes(SECRET)).toBe(false);
});

test('"back" is the system\'s on the start, and closes a sheet, then the document', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await expect.poll(() => phone.canGoBack).toBe(false);
  await openSample(page, 'en', samples);
  await expect.poll(() => phone.canGoBack).toBe(true);
  await press(page, 'Fill & sign');
  await press(page, 'Signature');
  await expect(page.getByRole('dialog')).toBeVisible();
  await phone.back();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (let i = 0; i < 3 && phone.canGoBack; i++) {
    await phone.back();
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await expect.poll(() => phone.canGoBack).toBe(false);
  await expect(button(page, '', 'Open a file', 'en')).toBeVisible();
});

test("a picture from the system's picker is put on the page, and going back adds nothing", async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await press(page, 'Fill & sign');
  await press(page, 'Image');
  await expect(marks(page)).toHaveCount(0);
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 40;
    canvas.height = 20;
    canvas.getContext('2d')!.fillRect(0, 0, 40, 20);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  phone.picture = { name: 'photo.png', bytes: Buffer.from(png, 'base64') };
  await press(page, 'Image');
  await expect(marks(page)).toHaveCount(1);
});

test('signatures are kept by the app, not only by the web view', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  await press(page, 'Fill & sign');
  await press(page, 'Signature');
  await press(page, 'Type name');
  await page.getByLabel('Your name').fill('Nora Hale');
  await press(page, 'Place signature on the page');
  await expect.poll(() => [...phone.kept.values()].join()).toContain('data:image/png');
});

test('a chosen file that cannot be read is named, and the others open', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  phone.nextFailed = ['torn.pdf'];
  await openFiles(page, 'en', [{ name: 'whole.pdf', bytes: samples.en }]);
  await expect(toast(page)).toContainText('torn.pdf');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('whole');
});

/** The copies of documents that "Recent files" holds in the web view's storage, as their ids. */
const copies = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const open = indexedDB.open('uts_pdf_studio_db');
        open.onsuccess = () => {
          const keys = open.result.transaction('recent_blobs').objectStore('recent_blobs').getAllKeys();
          keys.onsuccess = () => {
            open.result.close();
            resolve(keys.result.map(String));
          };
        };
      })
  );
/** Whether an entry of "Recent files" was written with edits that are not saved. */
const unsavedEntry = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const open = indexedDB.open('uts_pdf_studio_db');
        open.onsuccess = () => {
          const all = open.result.transaction('recent_meta').objectStore('recent_meta').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result.some((entry) => entry.hasUnsavedEdits));
          };
        };
      })
  );
/** Whether the entry with a save on its way says that nothing was changed since. */
const untouchedSave = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean | undefined>((resolve) => {
        const open = indexedDB.open('uts_pdf_studio_db');
        open.onsuccess = () => {
          const all = open.result.transaction('recent_meta').objectStore('recent_meta').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result.find((entry) => entry.unconfirmedSave)?.unconfirmedSave.untouched);
          };
        };
      })
  );
const listed = (page: Page) => expect(page.locator('main li img')).toBeVisible();

test('no copy of a file is kept that can be opened again from where it is', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples, 'private.pdf');
  await change(page);
  await press(page, 'Back to files');
  await listed(page);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
  expect(await copies(page)).toEqual([]);

  // Edits that were not saved come back, onto the file as it is read again.
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(marks(page)).toHaveCount(1);
  await expect(state(page)).toHaveText('Unsaved changes');
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  expect(await copies(page)).toEqual([]);
});

test('changed pages that are not saved are kept until they are in the file', async ({ page, samples }) => {
  await start(page, 'en');
  await openSample(page, 'en', samples, 'private.pdf');
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('Rotated');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // They are on the disk once: the draft holds them, and the list gave its own copy up.
  await expect.poll(() => phoneOf(page).drafts.size).toBe(1);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
  await expect.poll(() => copies(page)).toEqual([]);
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(state(page)).toHaveText('Unsaved changes');
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  const [first] = (await PDFDocument.load(phoneOf(page).saved[0].bytes)).getPages();
  expect(first.getRotation().angle).toBe(90);
});

test('where no draft can be made, the list keeps the changed pages itself', async ({ page, samples }) => {
  await start(page, 'en');
  phoneOf(page).faults.keepDraft = 'NO_SPACE';
  await openSample(page, 'en', samples, 'private.pdf');
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('no room to keep');
  await expect.poll(async () => (await copies(page)).length).toBe(1);
});

test('a recent file that cannot be reached stays in the list', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'cloud.pdf');
  await press(page, 'Back to files');
  await listed(page);
  await page.reload();
  phone.faults.reopen = 'UNREADABLE';
  await page.locator('main li > button').first().click();
  await expect(toast(page)).toContainText('cannot be reached now');
  await expect(page.locator('main li')).toHaveCount(1);
});

test('unsaved work that cannot be read stays listed, and the file is shown as it is', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  // no draft can stand in: there is no room for one
  phoneOf(page).faults.keepDraft = 'NO_SPACE';
  await openSample(page, 'en', samples, 'private.pdf');
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('Rotated');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
  await expect.poll(async () => (await copies(page)).length).toBe(1);
  // What is stored is no longer what was kept.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('uts_pdf_studio_db');
        open.onsuccess = () => {
          const tx = open.result.transaction('recent_blobs', 'readwrite');
          const all = tx.objectStore('recent_blobs').getAll();
          all.onsuccess = () => tx.objectStore('recent_blobs').put({ ...all.result[0], length: 1 });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      })
  );
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(toast(page)).toContainText('could not be read');
  await expect(state(page)).toHaveText('No changes');
  await expect.poll(async () => (await copies(page)).length).toBe(1);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
});

/** A save that the app keeping the file has not confirmed. */
async function unconfirmed(page: Page, samples: Record<'ar' | 'en', Buffer>) {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'cloud.pdf');
  await change(page);
  phone.faults.overwrite = 'UNCONFIRMED';
  await save(page);
  await expect(toast(page)).toContainText('Not confirmed yet');
  delete phone.faults.overwrite;
  return phone;
}
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const question = (page: Page) =>
  page.getByRole('dialog').filter({ hasText: 'Another program changed this file' });

test('a save that arrives late counts when the app comes back', async ({ page, samples, errors }) => {
  const phone = await unconfirmed(page, samples);
  phone.arrive();
  await comeBack(page);
  await expect(state(page)).toHaveText('Saved');
  expect(phone.saved).toEqual([]);
  errors.length = 0;
});

test('saving again after a late arrival writes nothing and asks nothing', async ({
  page,
  samples,
  errors,
}) => {
  const phone = await unconfirmed(page, samples);
  phone.arrive();
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await expect(question(page)).toHaveCount(0);
  expect(phone.saved).toEqual([]);

  // What is changed afterwards is saved over it as usual.
  await change(page);
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await expect(question(page)).toHaveCount(0);
  expect(phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  errors.length = 0;
});

test('changed since and then arrived: saved over without a question', async ({ page, samples, errors }) => {
  const phone = await unconfirmed(page, samples);
  await change(page);
  phone.arrive();
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await expect(question(page)).toHaveCount(0);
  expect(phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  errors.length = 0;
});

test('a save that never arrives is simply saved again', async ({ page, samples, errors }) => {
  const phone = await unconfirmed(page, samples);
  await comeBack(page);
  await expect(state(page)).toHaveText('Unsaved changes');
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  expect(phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  errors.length = 0;
});

test('a file that someone else changed is still asked about', async ({ page, samples, errors }) => {
  const phone = await unconfirmed(page, samples);
  phone.changeElsewhere(samples.ar);
  await save(page);
  await expect(question(page)).toBeVisible();
  expect(phone.saved).toEqual([]);
  errors.length = 0;
});

test('a save that arrives after the app was closed is known as our own', async ({
  page,
  samples,
  errors,
}) => {
  const phone = await unconfirmed(page, samples);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
  phone.arrive();
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(marks(page)).toHaveCount(1);
  await expect(state(page)).toHaveText('Saved');
  await change(page);
  await save(page);
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => phone.saved.map((s) => s.how)).toEqual(['overwrite']);
  errors.length = 0;
});

test('a share says that it is preparing, not saving', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples);
  let shared = () => {};
  phone.holds.share = new Promise<void>((resolve) => (shared = resolve));
  await press(page, 'Share');
  await expect(state(page)).toHaveText('Preparing…');
  shared();
  await expect(state(page)).toHaveText('No changes');
});

/** The system empties the web view's storage, or the person's "clear cache" does more than it says. */
const emptyWebStorage = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const gone = indexedDB.deleteDatabase('uts_pdf_studio_db');
        gone.onsuccess = () => resolve();
        gone.onerror = () => reject(gone.error);
      })
  );

test('unsaved work comes back after the web view’s storage was emptied', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'private.pdf');
  await change(page);
  await expect.poll(() => phone.drafts.size).toBe(1);

  await emptyWebStorage(page);
  await page.reload();
  await page.locator('main li > button').first().click();

  await expect(marks(page)).toHaveCount(1);
  await expect(state(page)).toHaveText('Unsaved changes');
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await expect.poll(() => phone.drafts.size).toBe(0);
});

test('changed pages come back from the draft too, though the file itself can still be opened', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'private.pdf');
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('Rotated');
  await expect.poll(() => phone.drafts.size).toBe(1);

  await emptyWebStorage(page);
  await page.reload();
  await page.locator('main li > button').first().click();
  await expect(state(page)).toHaveText('Unsaved changes');
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  const [first] = (await PDFDocument.load(phone.saved[0].bytes)).getPages();
  expect(first.getRotation().angle).toBe(90);
});

test('unsaved work on a file that is gone opens from the draft', async ({ page, samples }) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'private.pdf');
  await change(page);
  await expect.poll(() => phone.drafts.size).toBe(1);

  await page.reload();
  await listed(page);
  phone.faults.reopen = 'UNREADABLE';
  await page.locator('main li > button').first().click();

  await expect(marks(page)).toHaveCount(1);
  await expect(page.getByTestId('page-chip')).toBeVisible();
});

test('a change is in the draft as soon as the app is put away, and goes with the file only after a yes', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'private.pdf');
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect.poll(() => phone.drafts.size).toBe(1);
  const first = Buffer.from([...phone.drafts.values()][0].bytes);

  // Changed pages wait ten seconds to be sent, unless the app is put away.
  await expect(toast(page)).toHaveCount(0);
  await press(page, 'More');
  await press(page, 'Rotate this page');
  await expect(toast(page)).toContainText('Rotated');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect
    .poll(() => Buffer.from([...phone.drafts.values()][0].bytes).equals(first), { timeout: 5_000 })
    .toBe(false);

  await press(page, 'Back to files');
  await page.getByRole('button', { name: /^Options for/ }).click();
  await press(page, 'Remove from the list');
  await expect(page.getByRole('dialog').last()).toContainText('unsaved changes');
  await page.getByTestId('confirm-cancel').click();
  await expect(page.locator('main li')).toHaveCount(1);
  expect(phone.drafts.size).toBe(1);

  // Asked as well when the app was ended and only the list knows of the changes.
  await page.reload();
  await page.getByRole('button', { name: /^Options for/ }).click();
  await press(page, 'Remove from the list');
  await page.getByTestId('confirm-ok').click();
  await expect.poll(() => phone.drafts.size).toBe(0);
  await expect(page.locator('main li')).toHaveCount(0);
});

/** A document another app sent, which cannot be reached again: the list and the drafts are all the app has of it. */
async function sent(page: Page, samples: Record<'ar' | 'en', Buffer>) {
  await start(page, 'en');
  await phoneOf(page).send([{ name: 'sent.pdf', bytes: samples.en, canOverwrite: false, isLasting: false }]);
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');
  await change(page);
  // The draft holds the changed document, and the list gave its own copy up.
  await expect.poll(() => phoneOf(page).drafts.size).toBe(1);
  await expect.poll(() => copies(page)).toEqual([]);
  return phoneOf(page);
}
/** After a new start, the document in the list opens, as it was saved last. */
async function opensFromTheList(page: Page, entries = 1) {
  await page.reload();
  await expect(page.locator('main li')).toHaveCount(entries);
  // the one that was sent is the oldest
  await page.locator('main li').last().locator('> button').first().click();
  await expect(page.getByTestId('page-chip')).toContainText('1 / 4');
}
const undo = async (page: Page) => {
  await press(page, 'Fill & sign');
  await press(page, 'Undo');
  await press(page, 'Done');
};

test('a change that is undone leaves a sent document openable', async ({ page, samples }) => {
  const phone = await sent(page, samples);
  await undo(page);
  await expect(state(page)).toHaveText('No changes');
  await expect.poll(() => phone.drafts.size).toBe(0);
  await opensFromTheList(page);
  await expect(marks(page)).toHaveCount(0);
});

test('saving a copy of a sent document leaves the one in the list openable', async ({ page, samples }) => {
  const phone = await sent(page, samples);
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await expect.poll(() => phone.drafts.size).toBe(0);
  await opensFromTheList(page, 2);
  await expect(marks(page)).toHaveCount(0);
});

test('closing a sent document without saving leaves it openable', async ({ page, samples }) => {
  const phone = await sent(page, samples);
  await page.getByRole('button', { name: /open documents/ }).click();
  await page.getByRole('button', { name: /^Close sent/ }).click();
  await press(page, "Don't save");
  await expect.poll(() => phone.drafts.size).toBe(0);
  await opensFromTheList(page);
  await expect(marks(page)).toHaveCount(0);
});

/** The entry is written as saved while the draft still holds the only content: the app ended right there. */
const markEntrySaved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('uts_pdf_studio_db');
        open.onsuccess = () => {
          const tx = open.result.transaction('recent_meta', 'readwrite');
          const all = tx.objectStore('recent_meta').getAll();
          all.onsuccess = () =>
            tx.objectStore('recent_meta').put({
              ...all.result[0],
              annotations: [],
              hasUnsavedEdits: false,
              writtenAt: Date.now(),
            });
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      })
  );

test('the app ended before the list had the content back: the next start gives it back', async ({
  page,
  samples,
}) => {
  const phone = await sent(page, samples);
  await markEntrySaved(page);
  await page.reload();
  await expect.poll(() => phone.drafts.size).toBe(0);
  await expect.poll(async () => (await copies(page)).length).toBe(1);
  await opensFromTheList(page);
  await expect(marks(page)).toHaveCount(0);
});

test('where the content cannot be written back, the draft stays', async ({ page, samples, errors }) => {
  const phone = await sent(page, samples);
  // The list's storage is full: no document goes into it.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'recent_blobs') throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await undo(page);
  await expect(state(page)).toHaveText('No changes');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await opensFromTheList(page);
  expect(phone.drafts.size).toBe(1);
  errors.length = 0; // the app writes the refusal to the console
});

/** The page is ended while the app writes the file; `written`: the app had finished when that happened. */
async function endedWhileSaving(page: Page, samples: Record<'ar' | 'en', Buffer>, written: boolean) {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'cloud.pdf');
  await change(page);
  await expect.poll(() => unsavedEntry(page)).toBe(true);
  // The answer never comes: the page is gone before it.
  const never = new Promise<void>(() => {});
  if (written) phone.answers.overwrite = never;
  else phone.holds.overwrite = never;
  await save(page);
  await expect
    .poll(() => (written ? phone.saved.length : phone.calls.filter((c) => c === 'overwrite').length))
    .toBe(1);
  return phone;
}
const openFirst = async (page: Page) => {
  await page.locator('main li > button').first().click();
  await expect(marks(page).first()).toBeVisible();
};

test('a save the app finished after the page was ended is our own', async ({ page, samples }) => {
  const phone = await endedWhileSaving(page, samples, true);
  await phone.newPage();
  await openFirst(page);
  await expect(toast(page)).toHaveText('The save is confirmed');
  await expect(state(page)).toHaveText('Saved');
  await expect(marks(page)).toHaveCount(1);
  await expect.poll(() => unsavedEntry(page)).toBe(false);
  delete phone.answers.overwrite;
  await change(page);
  await save(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(state(page)).toHaveText('Saved');
});

test('a chosen document that was shown does not come again when the page starts anew', async ({
  page,
  samples,
}) => {
  await start(page, 'en');
  const phone = phoneOf(page);
  await openSample(page, 'en', samples, 'cloud.pdf');
  await change(page);
  await save(page);
  await expect(state(page)).toHaveText('Saved');
  await phone.newPage();
  await expect(page.locator('main li > button').first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByTestId('reading-area')).toHaveCount(0);
  await openFirst(page);
  await expect(marks(page)).toHaveCount(1);
  await expect(state(page)).toHaveText('No changes');
});

test('a save that had not arrived when the page was ended: the edits come back unsaved', async ({
  page,
  samples,
}) => {
  const phone = await endedWhileSaving(page, samples, false);
  delete phone.holds.overwrite;
  await phone.newPage();
  await openFirst(page);
  await expect(toast(page)).toContainText('were not saved');
  await expect(state(page)).toHaveText('Unsaved changes');
  await expect(marks(page)).toHaveCount(1);
});

test('changed again while the save was written: the newer edits are on the saved file, unsaved', async ({
  page,
  samples,
}) => {
  const phone = await endedWhileSaving(page, samples, true);
  await change(page);
  await expect.poll(() => untouchedSave(page)).toBe(false);
  await phone.newPage();
  await openFirst(page);
  await expect(marks(page)).toHaveCount(2);
  await expect(state(page)).toHaveText('Unsaved changes');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('cloud');
  delete phone.answers.overwrite;
  await save(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toast(page)).toContainText('Saved into the file you opened');
});
