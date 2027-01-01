#!/usr/bin/env node
/**
 * Uses the real desktop app the way a person does, and checks what then happens on the computer: files on the disk, what
 * comes out of the printer, windows, links, the clipboard.
 *
 *   node scripts/desktop-functions-test.mjs --wipe-this-machine --program <path of the installed program>
 *     [--shots <folder>] [--only <regular expression>] [--expect-faults]
 *
 * The keys and clicks are real ones (Windows: scripts/desktop/windows-computer.mjs, Linux: linux-computer.mjs), on an
 * English and on an Arabic keyboard. The end-to-end tests in tests/e2e play the program in a browser; this shows that the
 * program is really like that. Every check starts the app anew, so that one failure does not cause the next.
 *
 * `--expect-faults` is the control, for the published version 2.2.3: it passes only when every check that is marked with
 * the fault of that version fails, which proves that the check sees the fault.
 *
 * It deletes the data of the installed app, so it refuses to start without `--wipe-this-machine`.
 */
/* global document, window -- used inside computer.page(), which runs in the app window */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { PDFDocument, PDFName, PDFString, rgb } from 'pdf-lib';
import { arabicPdf, placeOf, STORES } from '../tests/arabicPdf.ts';
import { until } from './desktop/until.mjs';

const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
if (!process.argv.includes('--wipe-this-machine') || !option('--program')) {
  console.error(
    'This deletes the data of the installed app: only for a throwaway machine. See the top of the file.'
  );
  process.exit(2);
}
const program = resolve(option('--program'));
const shots = resolve(option('--shots') ?? 'shots');
const only = new RegExp(option('--only') ?? '');
const control = process.argv.includes('--expect-faults');
const work = mkdtempSync(join(tmpdir(), 'namat-'));
mkdirSync(shots, { recursive: true });

const WINDOWS = process.platform === 'win32';
const computer = WINDOWS
  ? await (await import('./desktop/windows-computer.mjs')).windowsComputer({ program, work })
  : await (await import('./desktop/linux-computer.mjs')).linuxComputer({ program, work });

// ---------------------------------------------------------------------------------------------- documents

const PAGES = [
  { name: 'red', color: rgb(1, 0, 0), size: [595, 842] },
  { name: 'green', color: rgb(0, 1, 0), size: [842, 595] }, // landscape
  { name: 'blue', color: rgb(0, 0, 1), size: [595, 842] },
];
/** Every page has its own colour in the upper half, so that it is recognised on paper. The lower half is empty. */
async function makePdf(name, pages = PAGES, filler = 0) {
  const doc = await PDFDocument.create();
  for (const [index, { color, size }] of pages.entries()) {
    const page = doc.addPage(size);
    page.drawRectangle({ x: 40, y: size[1] / 2, width: size[0] - 80, height: size[1] / 2 - 80, color });
    page.drawText(`Hello page ${index + 1}`, { x: 40, y: size[1] - 60, size: 30 });
  }
  if (filler) {
    const bytes = new Uint8Array(filler);
    for (let i = 0; i < filler; i += 97) bytes[i] = i;
    await doc.attach(bytes, 'filler.bin');
  }
  const path = join(work, name);
  writeFileSync(path, await doc.save());
  return path;
}

// ---------------------------------------------------------------------------------------------- the app

const fail = (message) => {
  throw new Error(message);
};
const say = (what, value) => (value ? value : fail(what));

/** The middle of the thing on the screen that carries this name, as a person would aim at it. */
const place = (name, { exact = true, nth = 0 } = {}) =>
  computer.page(
    (wanted, exact, nth) => {
      const names = (el) => [
        el.innerText,
        el.getAttribute('aria-label'),
        el.title,
        el.dataset?.testid,
        el.placeholder,
      ];
      const fits = (text) => {
        const plain = (text ?? '').replace(/\s+/g, ' ').trim();
        return exact ? plain === wanted : plain.includes(wanted);
      };
      const all = [
        ...document.querySelectorAll(
          'button, a, [role="button"], [role="menuitem"], input, textarea, label, [data-testid]'
        ),
      ].filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || !names(el).some(fits)) return false;
        const isInFront = () => {
          const { x, y, width, height } = el.getBoundingClientRect();
          const top = document.elementFromPoint(x + width / 2, y + height / 2);
          return Boolean(top) && (el.contains(top) || top.contains(el));
        };
        if (!isInFront()) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // a bar that is wider than the window
        return isInFront();
      });
      const area = (el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height;
      if (!exact) all.sort((a, b) => area(a) - area(b)); // the entry of a menu, not the menu around it
      const r = all.at(nth)?.getBoundingClientRect();
      return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height } : null;
    },
    name,
    exact,
    nth
  );
const find = (name, options) => until(`«${name}» on the screen`, 8, () => place(name, options));
async function click(name, options) {
  const at = await find(name, options);
  await computer.click(at.x, at.y, options);
}
const menu = async (title, entry, options) => {
  await click(title);
  await click(entry, options);
};
const text = () => computer.page(() => document.body.innerText);
const shows = (words, seconds = 10) =>
  until(`«${words}» on the screen`, seconds, async () => (await text()).includes(words));
const toast = () => computer.page(() => document.querySelector('[data-testid="toast"]')?.innerText ?? '');
const tabs = () =>
  computer.page(() =>
    [...document.querySelectorAll('[data-testid^="doc-tab-"]')].map((el) => el.innerText.trim())
  );
const tabCount = (count) =>
  until(`${count} open tabs`, 10, async () => (await tabs()).length === count).catch(async () =>
    fail(`${count} tabs expected, there are: ${(await tabs()).join(' | ') || 'none'}`)
  );
const marks = () => computer.page(() => document.querySelectorAll('[data-annotation-id]').length);
const saved = (file) => PDFDocument.load(readFileSync(file)).then((doc) => doc.getPageCount());
/** Any window the app did not have before: a dialog, a menu, a second browser window. */
const nothingElseOpens = async (what) => {
  await sleep(700);
  const others = computer.others();
  if ((await others).length)
    fail(`${what} opened «${(await others).map((w) => w.title || w.kind).join(', ')}»`);
};
const remember = () => computer.page(() => void (window.__sameInterface = true));
const notReloaded = async (what) => {
  await sleep(700);
  if (!(await computer.page(() => window.__sameInterface === true)))
    fail(`${what} loaded the interface anew`);
};

async function start(files = [], { arabic = false } = {}) {
  await computer.keyboard('en');
  await computer.open(files);
  await until('the interface', 30, () => place('app-menu-bar'));
  if (files.length) await until('the document', 15, async () => (await tabs()).length === files.length);
  await sleep(700);
  await computer.click(700, 480); // the keyboard goes to the page
  await computer.keyboard(arabic ? 'ar' : 'en');
  await sleep(200);
}
/** Puts a check mark on the page: the smallest edit there is. */
async function edit() {
  const before = await marks();
  await click('تعديل وتوقيع', { nth: -1 });
  await click('أضف علامة صح');
  await until('the check mark', 5, async () => (await marks()) === before + 1);
}
/** Colour of the document, as the app shows it: the upper half of the first page. */
const colourOf = () =>
  computer.page(() => {
    const canvas = document.querySelector('[data-page-number="1"] canvas');
    if (!canvas || canvas.width < 50) return null;
    const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height * 0.35, 1, 1).data;
    return r > 200 && g < 90 && b < 90 ? 'red' : `${r},${g},${b}`;
  });

// ---------------------------------------------------------------------------------------------- the checks

const checks = [];
/** `fault`: what version 2.2.3 did instead, per system when they differ. */
const check = (name, body, fault = null) => checks.push({ name, body, fault });
/** WebKit gives its own file dialog to the driver instead of showing it, so on Linux these need a look by hand. */
const checkWithWebDialog = (...args) => WINDOWS && check(...args);

check(
  'double-click: the file opens, and the next one in the same window',
  async () => {
    const first = await makePdf('تقرير السنة.pdf');
    const second = await makePdf('second one.pdf');
    await start([first]);
    await tabCount(1);
    say('the name of the file on its tab', (await tabs())[0].includes('تقرير السنة.pdf'));
    await until('the first page in its colour', 10, async () => (await colourOf()) === 'red');
    computer.doubleClick(second);
    await tabCount(2);
    computer.doubleClick(first); // open already: its tab, not a third one
    await sleep(1500);
    await tabCount(2);
  },
  'a second tab for the same file'
);

for (const arabic of [false, true]) {
  const keyboard = arabic ? 'Arabic keyboard' : 'English keyboard';
  const deaf = arabic ? 'no letter shortcut works' : null;

  check(
    `Ctrl+O, ${keyboard}`,
    async () => {
      const file = await makePdf('ملف للفتح.pdf');
      await start([], { arabic });
      await computer.press('Control+KeyO');
      await until('the dialog of the system', 10, computer.fileDialog);
      const alive = await Promise.race([computer.page(() => true), sleep(4000)]);
      await computer.chooseFile(file);
      await tabCount(1);
      say('the window freezes while the dialog is open', alive);
    },
    deaf ?? (WINDOWS ? null : 'the window freezes')
  );

  check(
    `Ctrl+N, Ctrl+W, ${keyboard}`,
    async () => {
      await start([], { arabic });
      await computer.press('Control+KeyN');
      await tabCount(1);
      await computer.press('Control+KeyW');
      await tabCount(0);
    },
    'no such shortcut'
  );

  check(
    `Ctrl+F, F3 and Ctrl+G, ${keyboard}`,
    async () => {
      await start([await makePdf('find.pdf')], { arabic });
      await computer.press('Control+KeyF');
      await until('the search box', 5, () =>
        computer.page(() => /ابحث/.test(document.activeElement?.placeholder ?? ''))
      );
      await computer.type('Hello');
      const counter = () =>
        computer.page(() => document.querySelector('[data-testid="search-counter"]')?.innerText);
      const first = await until('results', 10, counter);
      for (const next of ['F3', 'Control+KeyG']) {
        const before = await counter();
        await computer.keyboard(arabic ? 'ar' : 'en');
        await computer.press(next);
        await until(`the next result with ${next}`, 5, async () => (await counter()) !== before);
        await nothingElseOpens(next);
      }
      say('a counter', first);
    },
    deaf ?? 'F3 and Ctrl+G are not for the document'
  );

  check(
    `Ctrl+Z, Ctrl+Y, ${keyboard}`,
    async () => {
      await start([await makePdf('undo.pdf')], { arabic });
      await edit();
      await computer.press('Control+KeyZ');
      await until('undo', 5, async () => (await marks()) === 0);
      await computer.press('Control+KeyY');
      await until('redo', 5, async () => (await marks()) === 1);
    },
    'does nothing'
  );

  check(
    `Ctrl+S writes into the same file, Ctrl+Shift+S asks where, ${keyboard}`,
    async () => {
      const file = await makePdf('save.pdf');
      const copy = join(work, `نسخة ${arabic ? 'ع' : 'e'}.pdf`);
      const before = readFileSync(file);
      await start([file], { arabic });
      await edit();
      await computer.press('Control+KeyS');
      await until('the changed file on the disk', 10, () => !readFileSync(file).equals(before));
      say('the saved file has its 3 pages', (await saved(file)) === 3);
      await nothingElseOpens('Ctrl+S');
      say('the tab keeps its name', (await tabs())[0]?.includes('save.pdf'));
      const once = readFileSync(file);
      await click('أضف علامة صح'); // more work, saved to the same place without a question
      await computer.press('Control+KeyS');
      await until('the file changed again', 10, () => !readFileSync(file).equals(once));
      await nothingElseOpens('the second Ctrl+S');
      await computer.press('Control+Shift+KeyS');
      await computer.chooseFile(copy);
      await until('the copy on the disk', 10, () => existsSync(copy));
      say('the copy has its 3 pages', (await saved(copy)) === 3);
    },
    deaf ?? (WINDOWS ? null : 'the window freezes')
  );

  check(
    `Ctrl+P prints the document with its edits, ${keyboard}`,
    async () => {
      await start([await makePdf('print.pdf')], { arabic });
      await edit();
      await computer.press('Control+KeyP');
      await onPaper(`print-${arabic ? 'ar' : 'en'}`);
    },
    deaf ?? 'prints the window of the app, or nothing'
  );
}

/** Prints into a file and looks at the sheets: as many as the document has pages, of its size, with its colours. */
async function onPaper(name) {
  const paper = join(work, `${name}.pdf`);
  await computer.print(paper, (stage) => computer.picture(join(shots, `${name}-${stage}.png`)));
  await until('the printed file', 20, () => existsSync(paper) && readFileSync(paper).length > 1000);
  await sleep(500);
  const sheets = (await PDFDocument.load(readFileSync(paper))).getPages().map((sheet) => {
    const { width, height } = sheet.getSize();
    return `${Math.round(width)}x${Math.round(height)}`;
  });
  console.log(`      printed ${sheets.join(', ')}`);
  if (sheets.length !== 3) fail(`${sheets.length} sheets for a document of 3 pages`);
  await until('the app after printing', 15, () =>
    computer.page(() => !document.querySelector('#print-pages'))
  );
  computer.doubleClick(paper);
  await until('the printed file in the app', 15, async () =>
    (await tabs()).some((tab) => tab.includes(name))
  );
  const inFront = (tab) =>
    computer.page(
      (tab) =>
        document.querySelector('[data-testid^="doc-tab-"] [aria-current="page"]')?.innerText.includes(tab),
      tab
    );
  await until('the printed file in front', 10, () => inFront(name));
  await until('the red first page on paper', 10, async () => (await colourOf()) === 'red');
  const greenPixels = () =>
    computer.page(() => {
      const canvas = document.querySelector('[data-page-number="1"] canvas');
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let green = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 1] > data[i] + 60) green += 1;
      return green;
    });
  await until('the check mark on paper', 10, async () => (await greenPixels()) > 20).finally(() =>
    computer.picture(join(shots, `${name}-on-paper.png`))
  );
}

check(
  'printing with the buttons, and cancelling it',
  async () => {
    await start([await makePdf('buttons.pdf')]);
    await menu('ملف', 'طباعة المستند', { exact: false });
    await until('the print dialog', 15, computer.printDialog);
    await computer.cancelDialog();
    await until('the app after cancelling', 10, () =>
      computer.page(() => !document.querySelector('#print-pages'))
    );
    await click('أدوات وحفظ', { nth: -1 });
    await click('طباعة', { nth: -1 });
    await until('the print dialog', 15, computer.printDialog);
    await computer.cancelDialog();
    await sleep(500);
    say('the app still answers', await computer.page(() => true));
  },
  WINDOWS ? null : 'nothing happens'
);

check(
  'reload keys do not throw the work away',
  async () => {
    await start([await makePdf('reload.pdf')]);
    await remember();
    for (const keys of ['Control+KeyR', 'Control+Shift+KeyR', 'Control+F5']) {
      await computer.press(keys);
      await computer.press('Escape');
      await notReloaded(keys);
    }
    await click('brand-home');
    for (const keys of ['F5', 'Control+KeyR']) {
      await computer.press(keys);
      await notReloaded(`${keys} on the start page`);
    }
  },
  WINDOWS ? 'the interface loads anew' : null
);

check(
  'no window or tool of the browser engine shows',
  async () => {
    await start([await makePdf('engine.pdf')]);
    await remember();
    for (const keys of [
      'F3',
      'F7',
      'F12',
      'Control+Shift+KeyI',
      'Control+KeyU',
      'Control+KeyJ',
      'Control+KeyH',
      'Control+KeyE',
      'Control+KeyK',
    ]) {
      // prettier-ignore
      await computer.press(keys);
      await nothingElseOpens(keys);
      await computer.press('Escape');
    }
    await notReloaded('one of these keys');
  },
  WINDOWS ? 'its search bar on F3' : null
);

check(
  'the right mouse button: the menu of the app or none, never the one of a browser',
  async () => {
    await start([await makePdf('menu.pdf')]);
    for (const [x, y] of [
      [640, 15],
      [300, 700],
      [700, 480],
    ]) {
      // prettier-ignore
      await computer.click(x, y, { button: 'right' });
      await nothingElseOpens(`the right button at ${x},${y}`);
    }
    await shows('إضافة نص هنا', 3).catch(() => fail('the page has no menu of the app'));
  },
  'the menu of the browser'
);

check(
  'links open in the browser of the user',
  async () => {
    await start();
    await click('حول البرنامج');
    await computer.forgetLinks();
    const { href } = await computer.page(() => {
      const link = document.querySelector('[role="dialog"] a[href^="http"]');
      link.scrollIntoView();
      link.id = 'the-link';
      return { href: link.href };
    });
    const at = await computer.page(() => {
      const r = document.getElementById('the-link').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await computer.click(at.x, at.y);
    await until(`${href} in the browser`, 15, async () =>
      (await computer.link())?.startsWith(href.replace(/\/$/, ''))
    );
    say('the app itself stays where it is', (await text()).includes('حول البرنامج'));
  },
  'nothing happens'
);

check(
  'links inside a document: a web page opens in the browser, a page of the document comes up',
  async () => {
    const path = await makePdf('links.pdf');
    const doc = await PDFDocument.load(readFileSync(path));
    const [first, , third] = doc.getPages();
    const link = (y, more) =>
      first.node.addAnnot(
        doc.context.register(
          doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, y, 240, y + 40], ...more })
        )
      );
    const URI = PDFString.of('https://example.com/namat');
    link(700, { A: { Type: 'Action', S: 'URI', URI } });
    link(640, { Dest: [third.ref, PDFName.of('Fit')] });
    writeFileSync(path, await doc.save());
    await start([path]);
    await click('الانتقال إلى صفحة 3');
    await until('page 3 on the screen', 5, () =>
      computer.page(() => {
        const { top, bottom } = document.querySelector('[data-page-number="3"]').getBoundingClientRect();
        return top < window.innerHeight / 2 && bottom > 200;
      })
    );
    await computer.page(() => document.querySelector('[data-page-number="1"]').scrollIntoView());
    await computer.forgetLinks();
    await click('https://example.com/namat');
    await until('the web page in the browser', 15, async () =>
      (await computer.link())?.startsWith('https://example.com/namat')
    );
  },
  'nothing happens'
);

check(
  'a PDF dropped on the window opens, another file is explained',
  async () => {
    const pdf = await makePdf('ملف مسحوب.pdf');
    const other = join(work, 'notes.txt');
    writeFileSync(other, 'no PDF');
    await start();
    await computer.drop(other, (stage) => computer.picture(join(shots, `drop-other-${stage}.png`)));
    await until('an explanation', 5, async () => (await toast()).includes('PDF'));
    await computer.drop(pdf, (stage) => computer.picture(join(shots, `drop-${stage}.png`)));
    await tabCount(1);
  },
  'nothing happens'
);

check(
  'a page as a PNG picture, where the user wants it',
  async () => {
    const picture = join(work, 'صفحة.png');
    await start([await makePdf('picture.pdf')]);
    await menu('ملف', 'حفظ الصفحة الحالية كصورة PNG', { exact: false });
    await computer.chooseFile(picture);
    await until(
      'the picture on the disk',
      10,
      () => existsSync(picture) && readFileSync(picture).length > 100
    );
    say('a real PNG', readFileSync(picture).subarray(1, 4).toString() === 'PNG');
  },
  'the picture lands nowhere, or in a folder without a question'
);

check('copying text: selected on the page, and the whole page', async () => {
  await start([await makePdf('copy.pdf')], { arabic: true });
  let seen;
  const word = await until('text that can be selected, at rest', 10, async () => {
    const now = await computer.page(() => {
      const span = [...document.querySelectorAll('.textLayer span')].find((el) =>
        /Hello/.test(el.textContent)
      );
      const r = span?.getBoundingClientRect();
      return r && r.width > 20 ? { left: r.left, right: r.right, y: r.y + r.height / 2 } : null;
    });
    const isAtRest = now && JSON.stringify(now) === seen; // the page fits itself into the window first
    seen = JSON.stringify(now);
    return isAtRest && now;
  });
  await computer.emptyClipboard();
  await computer.select({ x: word.left + 1, y: word.y }, { x: word.right + 8, y: word.y });
  await computer.press('Control+KeyC');
  await until('the selected text on the clipboard', 5, async () =>
    /Hello page 1/.test(await computer.clipboard())
  );
  await computer.emptyClipboard();
  await click('نسخ النص');
  await click('نسخ النص بالكامل', { exact: false });
  await until('the text of the page on the clipboard', 5, async () =>
    /Hello page 1/.test(await computer.clipboard())
  );
});

for (const store of STORES) {
  check(
    `Arabic text that the file holds as ${store}: found, marked where it stands, copied as it reads`,
    async () => {
      const lines = ['دليل الأعمال والخدمات', 'قيمة الإيجار السنوي 38,500 ريال'];
      const file = join(work, `عربي ${store}.pdf`);
      writeFileSync(file, arabicPdf([lines, lines], store));
      await start([file], { arabic: true });
      await computer.press('Control+KeyF');
      await until('the search box', 5, () =>
        computer.page(() => /ابحث/.test(document.activeElement?.placeholder ?? ''))
      );
      for (const key of 'HGHULHG') await computer.press(`Key${key}`); // «الاعمال» on an Arabic keyboard
      const typed = await computer.page(() => document.activeElement.value);
      say(`«الاعمال» is typed, not «${typed}»`, typed === 'الاعمال');
      await until('a result on each page', 10, () =>
        computer.page(
          () => document.querySelector('[data-testid="search-counter"]')?.innerText.trim() === '1 من 2'
        )
      );
      const word = placeOf(lines[0], 0, 'الأعمال');
      const place = await until('one mark on the first page', 5, () =>
        computer.page(() => {
          const page = document.querySelector('[data-page-number="1"]');
          const found = page?.querySelectorAll('mark') ?? [];
          if (found.length !== 1) return null;
          const [mark, sheet] = [found[0], page.querySelector('canvas')].map((el) =>
            el.getBoundingClientRect()
          );
          const scale = sheet.width / 500;
          return { left: (mark.left - sheet.left) / scale, right: (mark.right - sheet.left) / scale };
        })
      );
      const off = Math.max(Math.abs(place.left - word.left), Math.abs(place.right - word.right));
      say(`the mark lies on the word, not ${off.toFixed(1)} points beside it`, off < 6);
      await computer.press('Escape');

      const second = placeOf(lines[1], 1, lines[1]);
      let seen;
      const line = await until('the second line, at rest', 10, async () => {
        const sheet = await computer.page(() => {
          const r = document.querySelector('[data-page-number="1"] canvas')?.getBoundingClientRect();
          const ready = document.querySelector('[data-page-number="1"] .textLayer span');
          return r && ready && r.width > 50 ? { left: r.left, top: r.top, scale: r.width / 500 } : null;
        });
        const atRest = sheet && JSON.stringify(sheet) === seen;
        seen = JSON.stringify(sheet);
        return (
          atRest && {
            left: sheet.left + second.left * sheet.scale,
            right: sheet.left + second.right * sheet.scale,
            y: sheet.top + (second.baseLine - 5) * sheet.scale,
          }
        );
      });
      await computer.emptyClipboard();
      await computer.select({ x: line.right - 2, y: line.y }, { x: line.left + 1, y: line.y });
      await computer.press('Control+KeyC');
      let copied;
      await until('the line on the clipboard', 5, async () => {
        copied = (await computer.clipboard()).trim();
        return copied.length > 5;
      });
      const plain = copied.replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ھ/g, 'ه');
      say(`the copied line reads like the page, not «${copied}»`, plain === lines[1]);
    },
    'no Arabic word is found'
  );
}

check(
  'copy, paste, cut, select all and undo in a text box, Arabic keyboard',
  async () => {
    await start([await makePdf('box.pdf')], { arabic: true });
    await computer.press('Control+KeyF');
    const box = () => computer.page(() => document.activeElement?.value ?? null);
    const boxHas = (what, value) => until(what, 5, async () => (await box()) === value);
    await computer.type('hello');
    await computer.keyboard('ar');
    await computer.press('Control+KeyA');
    await computer.press('Control+KeyC');
    await computer.press('Right');
    await computer.press('Control+KeyV');
    await boxHas('the pasted text', 'hellohello');
    await computer.press('Control+KeyZ');
    await boxHas('undo', 'hello');
    await computer.press('Control+KeyA');
    await computer.press('Control+KeyX');
    await boxHas('an empty box after cutting', '');
  },
  WINDOWS ? null : 'nothing happens'
);

check(
  'full screen and the slideshow',
  async () => {
    await start([await makePdf('slides.pdf')]);
    const before = await computer.size();
    const full = () =>
      computer.page(
        () => Boolean(document.fullscreenElement) || window.innerHeight >= window.screen.height - 2
      );
    await computer.press('F11');
    await until('full screen', 5, full);
    await computer.press('F11');
    await until(
      'the window as before',
      5,
      async () => (await computer.size()).height === before.height && !(await full())
    );
    await computer.press('F5');
    await until(
      'the slideshow in full screen',
      5,
      async () => (await place('إنهاء العرض', { exact: false })) && (await full())
    );
    await computer.press('Escape');
    await until(
      'one Escape to end it',
      5,
      async () => !(await place('إنهاء العرض', { exact: false })) && !(await full())
    );
  },
  'two times Escape'
);

check('zoom keys and Ctrl + wheel size the document, not the interface', async () => {
  await start([await makePdf('zoom.pdf')]);
  const look = () =>
    computer.page(() => ({
      page: Math.round(document.querySelector('[data-page-number="1"]').getBoundingClientRect().width),
      bar: Math.round(document.querySelector('[data-testid="app-menu-bar"]').getBoundingClientRect().height),
      ratio: window.devicePixelRatio,
    }));
  const first = await look();
  await computer.press('Control+Equal');
  await sleep(500);
  const larger = await look();
  say('Ctrl and + make the page larger', larger.page > first.page);
  await computer.press('Control+Minus');
  await computer.press('Control+Minus');
  await sleep(500);
  const smaller = await look();
  say('Ctrl and - make the page smaller', smaller.page < larger.page);
  await computer.wheel(700, 480, 3, 'Control');
  await sleep(700);
  const wheel = await look();
  say('Ctrl and the wheel make the page larger', wheel.page > smaller.page);
  say('the interface keeps its size', wheel.bar === first.bar && wheel.ratio === first.ratio);
});

check(
  'closed in full screen, the window has its old size at the next start',
  async () => {
    const file = await makePdf('full.pdf');
    await start([file]);
    const before = await computer.size();
    await computer.press('F11');
    await until('full screen', 5, async () => (await computer.size()).height > before.height);
    await sleep(500);
    await computer.press('Alt+F4');
    await until('the program to end', 10, async () => !(await computer.running()));
    await computer.open([file]);
    await until('the interface', 30, () => place('app-menu-bar'));
    await sleep(700);
    const after = await computer.size();
    say(
      `${after.width}x${after.height} instead of ${before.width}x${before.height}`,
      Math.abs(after.width - before.width) < 3 && Math.abs(after.height - before.height) < 3
    );
  },
  'as large as the screen'
);

check('closing the window: at once without changes', async () => {
  await start([await makePdf('close.pdf')]);
  await computer.closeButton();
  await until('the program to end', 10, async () => !(await computer.running()));
});

check(
  'closing the window with unsaved work asks: cancel, save, close without saving',
  async () => {
    const file = await makePdf('unsaved.pdf');
    const before = readFileSync(file);
    await start([file]);
    await edit();
    await computer.closeButton();
    await sleep(1500);
    say('the program is still there', await computer.running());
    await shows('تعديلات غير محفوظة');
    await computer.picture(join(shots, 'close-question.png'));
    await computer.press('Escape');
    await sleep(500);
    say('the work is still there after "cancel"', (await marks()) === 1);
    await computer.press('Alt+F4');
    await shows('تعديلات غير محفوظة');
    await click('حفظ وإغلاق');
    await until('the program to end', 10, async () => !(await computer.running()));
    say('the changes are in the file', !readFileSync(file).equals(before));

    const again = readFileSync(file);
    await start([file]);
    await edit();
    await computer.closeButton();
    await click('إغلاق بدون حفظ');
    await until('the program to end', 10, async () => !(await computer.running()));
    say('the file is as it was', readFileSync(file).equals(again));
  },
  'the work is lost without a word'
);

check(
  'work that was not saved comes back after the program was killed',
  async () => {
    const file = await makePdf('crash.pdf');
    await start([file]);
    await edit();
    await sleep(2500); // the app writes its own copy a moment after the last change
    await computer.kill();
    await start([file]);
    await until('the check mark from before', 10, async () => (await marks()) === 1);
  },
  'the work is gone'
);

check(
  'after "save and close" the next start shows the saved file, not an older draft',
  async () => {
    const file = await makePdf('draft.pdf');
    await start([file]);
    await edit();
    await sleep(2500); // the app keeps a draft of this
    await edit();
    await computer.closeButton();
    await click('حفظ وإغلاق');
    await until('the program to end', 10, async () => !(await computer.running()));
    await start([file]);
    await until('both check marks', 10, async () => (await marks()) === 2);
    say('it is not marked as unsaved', !(await tabs())[0].includes('●'));
  },
  'closes without a question'
);

check(
  'a file that another program changed is not overwritten without a question',
  async () => {
    const file = await makePdf('shared.pdf');
    await start([file]);
    await edit();
    await makePdf('shared.pdf', [...PAGES, ...PAGES]);
    await computer.press('Control+KeyS');
    await shows('الملف تغيّر من برنامج آخر');
    say('the newer file is still there', (await saved(file)) === 6);
    await click('الحفظ فوقه');
    await until('the file of this app on the disk', 10, async () => (await saved(file)) === 3);
  },
  'the newer file is lost'
);

check(
  'a recent file opens from its place on the disk, and saves back into it',
  async () => {
    const file = await makePdf('recent.pdf');
    await start([file]);
    await computer.closeButton();
    await until('the program to end', 10, async () => !(await computer.running()));
    await start();
    await makePdf('recent.pdf', [...PAGES, ...PAGES]); // changed by another program meanwhile
    await click('recent.pdf');
    await tabCount(1);
    await until(
      'the 6 pages it has now',
      10,
      async () => /6/.test(await text()) && (await text()).includes('الصفحات (6)')
    );
    const before = readFileSync(file);
    await edit();
    await computer.press('Control+KeyS');
    await until('the changed file on the disk', 10, () => !readFileSync(file).equals(before));
  },
  'an old copy opens, and saving asks for a new place'
);

check(
  'the start page over an open file: shortcuts leave the hidden file alone',
  async () => {
    const file = await makePdf('hidden.pdf');
    await start([file]);
    await edit();
    const before = readFileSync(file);
    await click('brand-home');
    await shows('فتح ملف PDF من جهازك');
    for (const keys of ['Control+KeyS', 'Control+KeyP', 'Control+KeyF', 'Control+KeyW']) {
      await computer.press(keys);
      await nothingElseOpens(keys);
    }
    say('the hidden file was not written', readFileSync(file).equals(before));
    await tabCount(1);
    await computer.press('Control+Tab');
    await until('the file again, with its change', 5, async () => (await marks()) === 1);
  },
  'the hidden file is saved, printed or closed'
);

checkWithWebDialog('merging another PDF asks for a file and adds its pages', async () => {
  const other = await makePdf('to merge.pdf');
  await start([await makePdf('merge.pdf')]);
  await click('دمج ملف PDF', { exact: false });
  await computer.chooseFile(other);
  await shows('الصفحات (6)');
});

check(
  'a write-protected file says so and asks for another place',
  async () => {
    const file = await makePdf('locked.pdf');
    const copy = join(work, 'locked copy.pdf');
    await start([file]);
    await edit();
    const unlock = await computer.protect(file);
    try {
      await computer.press('Control+KeyS');
      await until('the dialog for another place', 10, computer.fileDialog);
      await computer.chooseFile(copy);
      await until('the copy on the disk', 10, () => existsSync(copy));
    } finally {
      await unlock();
    }
  },
  WINDOWS ? null : 'the window freezes'
);

check('a file of 60 MB opens and saves without a long wait', async () => {
  const file = await makePdf('large.pdf', PAGES, 60 * 1024 * 1024);
  const before = readFileSync(file).length;
  let from = Date.now();
  await start([file]);
  const opened = Date.now() - from;
  await edit();
  from = Date.now();
  await computer.press('Control+KeyS');
  await until('the changed file on the disk', 60, () => readFileSync(file).length !== before);
  console.log(`      opened with the program in ${opened} ms, saved in ${Date.now() - from} ms`);
  say('not longer than 20 seconds to open', opened < 20_000);
});

check(
  'the whole window is on the screen when the app starts for the first time',
  async () => {
    await start([await makePdf('first.pdf')]);
    const { y, height } = await computer.size();
    const room = await computer.page(() => window.screen.availTop + window.screen.availHeight);
    say(`the window ends at ${y + height}, the free screen at ${room}`, y >= -1 && y + height <= room + 10);
  },
  WINDOWS ? 'its lower part is behind the task bar' : null
);

check(
  'About: the version and whether there is a newer one, no history',
  async () => {
    await start();
    await click('حول البرنامج');
    await sleep(1500);
    const about = await computer.page(() => document.querySelector('[role="dialog"]').innerText);
    await computer.picture(join(shots, 'about.png'));
    say('the version of the app', /\d+\.\d+\.\d+/.test(about));
    if (/سجل|2\.2\.0|2\.1\./.test(about)) fail('the history of older versions is there');
  },
  'the history of older versions'
);

// Long: runs only when it is asked for by name (`--only "start after start"`).
if (WINDOWS && option('--only') && only.test('start after start')) {
  check('start after start: the page comes up every time', async () => {
    const file = await makePdf('again.pdf');
    const late = [];
    const until12 = Date.now() + 12 * 60_000;
    let starts = 0;
    for (; Date.now() < until12; starts += 1) {
      if (starts % 2 === 0) await computer.forgetEverything(); // the first start ever, and one with what was there before
      const from = Date.now();
      try {
        await computer.open([file]);
        await until('the interface', 20, () => place('app-menu-bar'));
      } catch (error) {
        late.push(starts);
        console.log(`      start ${starts + 1} (${starts % 2 ? 'with' : 'without'} data): ${error.message}`);
        await computer.picture(join(shots, `start-${starts + 1}.png`));
        const came = await until('it after all', 60, async () =>
          (await computer.webView()).includes('tauri.localhost')
        )
          .then(() => `after ${((Date.now() - from) / 1000).toFixed(0)}s the page was there`)
          .catch(() => `after ${((Date.now() - from) / 1000).toFixed(0)}s still nothing`);
        console.log(`      ${came}; ${await computer.webView()}`);
        await computer.picture(join(shots, `start-${starts + 1}-later.png`));
      }
      await computer.kill();
    }
    console.log(`      ${starts} starts, without a page: ${late.length}`);
    say(`every start of ${starts} shows the page`, late.length === 0);
  });
}

// ---------------------------------------------------------------------------------------------- the run

const rows = [];
for (const { name, body, fault } of checks.filter((c) => only.test(c.name))) {
  const from = Date.now();
  let problem = null;
  await computer.forgetEverything();
  try {
    await body();
  } catch (error) {
    problem = error.message.split('\n')[0];
    if (!computer.running()) problem += `; the program is gone. ${computer.lastWords?.() ?? ''}`;
    else if (computer.describe) console.log(`      windows: ${await computer.describe()}`);
    await computer.picture(join(shots, `FAILED ${name.replace(/[^\w+ -]/g, '')}.png`));
  }
  await computer.kill().catch((error) => (problem ??= `did not end: ${error.message}`));
  const right = control ? Boolean(problem) === Boolean(fault) : !problem;
  rows.push({ name, right, problem });
  console.log(
    `${right ? 'OK    ' : 'WRONG '} ${name} (${((Date.now() - from) / 1000).toFixed(0)}s)${problem ? `\n       ${problem}` : ''}`
  );
}
await computer.finish();

const wrong = rows.filter((row) => !row.right).length;
const table = [
  `| ${computer.system}${control ? ', control with the old version' : ''} | result |`,
  '| --- | --- |',
  ...rows.map((row) => `| ${row.name} | ${row.problem ? `**fails**: ${row.problem}` : 'works'} |`),
].join('\n');
writeFileSync(join(shots, `functions-${computer.system}.md`), `${table}\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
console.log(`\n${rows.length - wrong} of ${rows.length} as expected`);
process.exit(wrong ? 1 : 0);
