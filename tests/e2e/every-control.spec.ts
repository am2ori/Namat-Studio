import { mkdirSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { startDesktop, type FakeDesktop } from './fakeDesktop';

/**
 * Presses every control of the desktop app, in Arabic and in English, each one in a fresh copy of the place it is in, and
 * then what appears because of it: menus, dialogs, the buttons in them. Fails when one of them does nothing, when
 * something breaks, or when words of the other language show.
 *
 * What each control did is written to `controls-report/*.md`, to be read by a person: a test cannot know whether
 * the effect is the right one.
 */

type Lang = 'ar' | 'en';
const FILE = '/docs/report.pdf';
const SECOND = '/docs/second.pdf';

let samplePdf: Buffer;
let secondPdf: Buffer;
test.beforeAll(async () => {
  const make = async (pages: number, withForm: boolean) => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 1; i <= pages; i++) {
      const page = doc.addPage([420, 560]);
      page.drawText(`Page ${i} 123`, { x: 40, y: 480, size: 24, font });
    }
    if (withForm) {
      const name = doc.getForm().createTextField('name');
      name.addToPage(doc.getPage(0), { x: 40, y: 380, width: 200, height: 24 });
      const agree = doc.getForm().createCheckBox('agree');
      agree.addToPage(doc.getPage(0), { x: 40, y: 340, width: 18, height: 18 });
    }
    return Buffer.from(await doc.save());
  };
  samplePdf = await make(3, true);
  secondPdf = await make(2, false);
});

const words = (lang: Lang, ar: string, en: string) => (lang === 'ar' ? ar : en);
const tab = (page: Page, lang: Lang, ar: string, en: string) =>
  page.locator(`button[aria-pressed][aria-label="${words(lang, ar, en)}"]`).click();

/** The places a person can be in before pressing something. */
const PLACES: Record<string, { files?: string[]; go?: (page: Page, lang: Lang) => Promise<void> }> = {
  'start page': { files: [] },
  'start page with recent files': {
    files: [FILE, SECOND],
    go: async (page) => {
      for (let i = 0; i < 2; i++) await page.keyboard.press('Control+w');
    },
  },
  'document, reading': {},
  'document, editing': {
    go: (page, lang) => tab(page, lang, 'تعديل وتوقيع', 'Edit & Sign'),
  },
  'document, a mark selected': {
    go: async (page, lang) => {
      await tab(page, lang, 'تعديل وتوقيع', 'Edit & Sign');
      await page.getByRole('button', { name: '✓', exact: true }).click();
    },
  },
  'document, pages': {
    go: (page, lang) => tab(page, lang, 'الصفحات', 'Pages'),
  },
  'document, tools': {
    go: (page, lang) => tab(page, lang, 'أدوات وحفظ', 'Tools & Export'),
  },
  'two documents': { files: [FILE, SECOND] },
  'menu of the page': {
    go: (page) =>
      page.locator('[data-page-number="1"]').click({ button: 'right', position: { x: 200, y: 400 } }),
  },
};
/** What is in this place too was pressed there already. */
const SHARED = 'document, reading';

interface Control {
  key: string;
  name: string;
  kind: string;
  /** Chosen already: pressing it again rightly changes nothing. */
  chosen: boolean;
  disabled: boolean;
  /** In a menu or a dialog, not on the ground of the window. */
  onTop: boolean;
}

/** Everything on the screen that can be pressed now, not what a dialog covers. Marks each one for the click. */
const controls = (page: Page): Promise<Control[]> =>
  page.evaluate(() => {
    const seen = new Map<string, number>();
    const list: Control[] = [];
    const menu = document.querySelector('[role="menu"]'); // scrolling closes it, as it should
    const dialog = [...document.querySelectorAll('[role="dialog"]')].pop(); // nobody can scroll what is behind it
    document.querySelectorAll('[data-control]').forEach((el) => el.removeAttribute('data-control'));
    const all = document.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, label:has(input[type="file"]), [role="button"], [role="menuitem"]'
    );
    for (const el of all) {
      let r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
      const inFront = () => {
        r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return Boolean(top) && (el.contains(top) || Boolean(top!.contains(el)));
      };
      if (!inFront() && !menu && (!dialog || dialog.contains(el)))
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (!inFront()) continue;
      const name = (
        el.getAttribute('aria-label') ||
        el.innerText ||
        el.title ||
        el.getAttribute('placeholder') ||
        el.closest('label')?.innerText ||
        el.dataset.testid ||
        `(${el.tagName.toLowerCase()} without a name)`
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);
      if (count > 2) continue; // the same button for one more page
      const key = count > 1 ? `${name} (${count})` : name;
      el.dataset.control = key;
      list.push({
        key,
        name,
        kind:
          el instanceof HTMLInputElement
            ? el.type
            : el.matches('label')
              ? 'file'
              : el.matches('a[href]')
                ? 'link'
                : el.tagName.toLowerCase(),
        chosen:
          /\S\s*✓$/.test(el.innerText.trim()) ||
          ['aria-pressed', 'aria-current', 'aria-selected', 'aria-checked'].some(
            (name) => !['false', null].includes(el.getAttribute(name))
          ),
        disabled:
          (el as HTMLButtonElement).disabled === true || (el as HTMLTextAreaElement).readOnly === true,
        onTop: (function above(node: Element | null): boolean {
          if (!node || node === document.body) return false;
          const { position, zIndex } = getComputedStyle(node);
          return (
            position === 'fixed' ||
            (position === 'absolute' && Number(zIndex) >= 30) ||
            above(node.parentElement)
          );
        })(el),
      });
    }
    return list;
  });

interface Look {
  html: string;
  lines: string[];
  /** What the app asked its shell, and what it copied. */
  calls: string[];
  copied: string[];
  /** The message at the bottom of the window. */
  message: string;
  isFullscreen: boolean;
  /** What the app remembers for the next time it starts. */
  settings: string;
  other: string;
}

/** What the app asks its shell without being told to. */
const BY_ITSELF = new Set(['updater_enabled', 'set_unsaved_changes', 'drain_pending_files']);

async function look(page: Page, desktop: FakeDesktop): Promise<Look> {
  const seen = await page.evaluate(() => {
    // A message that fades away by itself is not what the control did.
    const pill = document.querySelector<HTMLElement>('[data-testid="toast"]');
    const message = pill?.innerText.trim() ?? '';
    return {
      message,
      // without the clock of the slideshow, and the marks of this test
      html: document.body.innerHTML
        .replace(pill?.outerHTML ?? '', '')
        .replace(/\d\d:\d\d/g, '')
        .replace(/ data-control="[^"]*"/g, ''),
      lines: document.body.innerText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && line !== message && !/^\d\d:\d\d$/.test(line)),
      isFullscreen: Boolean(document.fullscreenElement),
      settings: JSON.stringify(Object.entries(localStorage).sort()),
      other: JSON.stringify([
        Array.from(document.querySelectorAll('input, textarea, select'), (el) =>
          (el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'radio'
            ? (el as HTMLInputElement).checked
            : (el as HTMLInputElement).value
        ),
        Array.from(document.querySelectorAll('main, main *, [role="dialog"] *'))
          .filter((el) => el.scrollTop || el.scrollLeft)
          .map((el) => [Math.round(el.scrollTop), Math.round(el.scrollLeft)]),
        document.activeElement?.tagName === 'INPUT' ? document.activeElement.getAttribute('placeholder') : '',
      ]),
    };
  });
  const copied = await page.evaluate(() => (window as unknown as { __copied?: string[] }).__copied ?? []);
  const asked = desktop.calls.filter(({ cmd }) => !BY_ITSELF.has(cmd));
  return { ...seen, calls: asked.map(({ cmd }) => `asks the system: ${cmd}`), copied };
}
const sameLook = (a: Look, b: Look) =>
  a.html === b.html &&
  a.calls.length === b.calls.length &&
  a.copied.length === b.copied.length &&
  a.other === b.other &&
  a.isFullscreen === b.isFullscreen &&
  a.settings === b.settings &&
  (!b.message || a.message === b.message);

/** Waits until something is different from `before`, or long enough to be sure, and then until nothing changes any more. */
async function settle(page: Page, desktop: FakeDesktop, before?: Look): Promise<Look> {
  let last = await look(page, desktop);
  for (let i = 0; before && i < 25 && sameLook(before, last); i++) {
    await page.waitForTimeout(100);
    last = await look(page, desktop);
  }
  let quiet = 0;
  for (let i = 0; i < 60 && quiet < 3; i++) {
    await page.waitForTimeout(100);
    const now = await look(page, desktop);
    quiet = sameLook(last, now) ? quiet + 1 : 0;
    last = now;
  }
  return last;
}

/** Words of the other language on the screen, also in the hints of buttons. */
const wrongWords = (page: Page, before: Lang): Promise<string[]> =>
  page.evaluate(
    ([before, onPaper]) => {
      const { lang } = document.documentElement; // one of the controls changes it
      const texts: string[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (parent.closest('style, script, textarea, .textLayer, [data-annotation-id]')) continue;
        if (lang !== before && parent.closest('[data-testid="toast"]')) continue; // said before it was changed
        if (parent.getClientRects().length) texts.push(node.textContent!.trim());
      }
      document.querySelectorAll('[title], [aria-label], [placeholder]').forEach((el) => {
        for (const name of ['title', 'aria-label', 'placeholder']) texts.push(el.getAttribute(name) ?? '');
      });
      const names =
        /Switch to English|التبديل إلى العربية|(?:حقل|Field): \S+|ستوديو نمط|نمط PDF|نمط|العربية|عربي|Namat Studio|Namat|Umar Ali|umarali\.cc|English|\S*\.(?:pdf|png)|\bPDF\b|\bPNG\b|\bJPG\b|\bAES(?:-\d+)?\b|\bCtrl\b|\bShift\b|\bEsc\b|\bEnter\b|\bTab\b|\bDel(?:ete)?\b|\bF\d+\b|\bA[45]\b|\bLetter\b|\b[KM]B\b|\bv\d[\d.]*/g;
      const other = lang === 'ar' ? /[A-Za-z]{3,}/ : /[\u0621-\u064A]/;
      return [
        ...new Set(
          texts.filter((text) => other.test(text.replace(names, '').replace(new RegExp(onPaper, 'g'), '')))
        ),
      ];
    },
    [before, ON_PAPER] as const
  );

interface Row {
  path: string[];
  kind: string;
  did: string;
  problems: string[];
}

async function openPlace(page: Page, lang: Lang, place: string): Promise<FakeDesktop> {
  const { files = [FILE], go } = PLACES[place];
  await page.addInitScript((chosen) => {
    if (!localStorage.getItem('namat_lang')) localStorage.setItem('namat_lang', chosen);
  }, lang);
  const desktop = await startDesktop(page, { [FILE]: samplePdf, [SECOND]: secondPdf }, files);
  if (files.length) {
    for (const path of files) {
      await page
        .getByRole('button', { name: path.split('/').pop(), exact: true })
        .first()
        .waitFor();
    }
    await page.locator('[data-page-number="1"] canvas').first().waitFor();
  }
  await go?.(page, lang);
  return desktop;
}

/** Uses the control as its kind is meant to be used. */
async function press(page: Page, { key, kind }: Control): Promise<void> {
  const target = page.locator(`[data-control=${JSON.stringify(key)}]`).first();
  switch (kind) {
    case 'text':
    case 'search':
    case 'password':
    case 'textarea':
      await target.fill('123');
      return;
    case 'number':
      await target.fill('2');
      await target.press('Enter');
      return;
    case 'range': {
      const { min, max, value } = await target.evaluate((el: HTMLInputElement) => ({
        min: el.min,
        max: el.max,
        value: el.value,
      }));
      await target.fill(value === max ? min : max);
      return;
    }
    case 'color':
      await target.fill('#123456');
      return;
    case 'date':
      await target.fill('2026-01-02');
      return;
    case 'select': {
      const others = await target.evaluate((el: HTMLSelectElement) =>
        [...el.options].filter((option) => !option.selected && !option.disabled).map((option) => option.value)
      );
      if (others[0] !== undefined) await target.selectOption(others[0]);
      return;
    }
    default:
      // A mark is a button for the keyboard and the screen reader only: the mouse takes hold of what lies under it.
      if (await target.evaluate((el) => 'markButton' in (el as HTMLElement).dataset))
        await target.press('Enter');
      else await target.click({ timeout: 3000 });
      return;
  }
}
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/**
 * After these everything rightly looks as it did before the menu or dialog was opened: they only close it, or ask for what
 * is there already (the text as it was, the open file, the zoom a document starts with).
 */
const CLOSES =
  /إغلاق|إلغاء|رجوع|خروج|إنهاء|Close|Cancel|Back|Exit|حفظ النص على الورقة|Save Text on Page|^report\.pdf|ملاءمة عرض الشاشة|Fit to Screen Width|^\d+%$/i;
/** Words that are meant for the paper, whatever the language of the app. */
const ON_PAPER =
  '\\b(?:APPROVED|CONFIDENTIAL|REVIEWED|URGENT|PAID IN FULL|DRAFT COPY)\\b|صفحة \\d من \\d(?: \\(Arabic\\))?';

function describeChange(before: Look, after: Look): string {
  const added = after.lines.filter((line) => !before.lines.includes(line));
  const removed = before.lines.filter((line) => !after.lines.includes(line));
  const calls = [...after.calls.slice(before.calls.length), ...after.copied.slice(before.copied.length)];
  const parts = [
    [...new Set(calls)].join(', '),
    after.message && after.message !== before.message ? `says «${after.message}»` : '',
    added.length ? `shows «${added.slice(0, 4).join(' / ').slice(0, 140)}»` : '',
    removed.length ? `removes «${removed.slice(0, 2).join(' / ').slice(0, 70)}»` : '',
  ].filter(Boolean);
  if (after.isFullscreen !== before.isFullscreen)
    parts.push(after.isFullscreen ? 'fills the screen' : 'leaves full screen');
  if (after.settings !== before.settings) parts.push('remembers a setting');
  if (parts.length) return parts.join('; ');
  if (after.html !== before.html) return 'changes the look';
  return after.other !== before.other ? 'changes a value, the scroll position or full screen' : '';
}

/** Another size with, for example, `AUDIT_WINDOW=800x600`: the smallest one that the desktop app allows. */
const [WIDTH, HEIGHT] = (process.env.AUDIT_WINDOW ?? '1400x900').split('x').map(Number);
const WINDOW = { width: WIDTH, height: HEIGHT };

for (const lang of ['ar', 'en'] as const) {
  for (const place of Object.keys(PLACES)) {
    test(`${lang}: every control of «${place}» does something @every-control`, async ({ browser }) => {
      test.setTimeout(900_000);
      const rows: Row[] = [];
      const strange = new Set<string>();

      /** A fresh copy of the place, with `path` pressed; the last one is looked at closely. */
      const visit = async (path: Control[]) => {
        const context = await browser.newContext({
          viewport: WINDOW,
          permissions: ['clipboard-read', 'clipboard-write'],
        });
        await context.addInitScript(() => {
          const copied: string[] = [];
          (window as unknown as { __copied: string[] }).__copied = copied;
          for (const name of ['writeText', 'write'] as const) {
            const real = navigator.clipboard[name].bind(navigator.clipboard) as (
              value: unknown
            ) => Promise<void>;
            navigator.clipboard[name] = (value: unknown) => {
              copied.push(`copies ${typeof value === 'string' ? `«${value.slice(0, 40)}»` : 'a picture'}`);
              return real(value);
            };
          }
        });
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        let chosenFiles = 0;
        page.on('filechooser', (chooser) => {
          chosenFiles += 1;
          void chooser
            .element()
            .evaluate((el) => /image/.test((el as HTMLInputElement).accept))
            .then((isPicture) =>
              chooser.setFiles(
                isPicture
                  ? { name: 'logo.png', mimeType: 'image/png', buffer: PIXEL }
                  : { name: 'second.pdf', mimeType: 'application/pdf', buffer: secondPdf }
              )
            );
        });
        const problems: string[] = [];
        page.on('pageerror', (error) => problems.push(`breaks: ${error.message}`));
        page.on('console', (message) => {
          if (message.type() === 'error') problems.push(`complains: ${message.text().slice(0, 160)}`);
        });
        try {
          const desktop = await openPlace(page, lang, place);
          const looks = [await settle(page, desktop)];
          let did = '';
          for (const [i, control] of path.entries()) {
            const here = await controls(page); // marks them
            if (!here.some(({ key }) => key === control.key))
              return { did: '(shows for a moment only)', problems, now: [] };
            chosenFiles = 0;
            await page.mouse.move(700, 400); // the bar of the slideshow hides from a mouse that rests
            await page.mouse.move(702, 400);
            try {
              await press(page, control);
            } catch (error) {
              if ((await controls(page)).some(({ key }) => key === control.key)) throw error;
              return { did: '(shows for a moment only)', problems, now: [] }; // the work it stops was done first
            }
            const before = looks[i];
            let after = await settle(page, desktop, before);
            // A menu closes at once; what its entry does may take a moment longer.
            const isBack = () => looks.slice(0, i).some((earlier) => sameLook(earlier, after));
            if (isBack()) after = await settle(page, desktop, after);
            looks.push(after);
            if (i < path.length - 1) continue;
            did = (chosenFiles ? 'asks for a file; ' : '') + describeChange(before, after);
            if (isBack() && !control.chosen && !CLOSES.test(control.name))
              problems.push('does nothing but close the menu or dialog it is in');
          }
          (await wrongWords(page, lang)).forEach((text) => strange.add(text));
          const now = await controls(page);
          return { did, problems, now };
        } catch (error) {
          return {
            did: '',
            problems: [...problems, `could not be pressed: ${String(error).split('\n')[0]}`],
            now: [],
          };
        } finally {
          await context.close();
        }
      };

      const known = new Set<string>();
      if (place !== SHARED && !place.startsWith('start page')) {
        const context = await browser.newContext({ viewport: WINDOW });
        const page = await context.newPage();
        await settle(page, await openPlace(page, lang, SHARED));
        (await controls(page)).forEach(({ key }) => known.add(key));
        await context.close();
      }

      const start = await visit([]);
      expect(start.problems).toEqual([]);
      const queue: Control[][] = start.now.map((control) => [control]);
      const fresh = (path: Control[]) => {
        const { key, disabled } = path[path.length - 1];
        if (disabled || known.has(key)) return false;
        known.add(key);
        return true;
      };
      const work = async () => {
        for (let path = queue.shift(); path; path = queue.shift()) {
          if (!fresh(path)) continue;
          const control = path[path.length - 1];
          const { did, problems, now } = await visit(path);
          if (!did && !control.chosen && !problems.length) problems.push('does nothing');
          if (process.env.AUDIT_LOG)
            console.log(place, lang, path.map((c) => c.key).join(' > '), '=>', did, problems);
          rows.push({
            path: path.map((step) => step.key),
            kind: control.kind,
            did: did || (control.chosen ? 'is chosen already' : ''),
            problems,
          });
          if (path.length < 4)
            for (const next of now) if (next.onTop && !known.has(next.key)) queue.push([...path, next]);
        }
      };
      await Promise.all([work(), work(), work()]);

      const cell = (text: string) => text.replaceAll('|', '\\|');
      mkdirSync('controls-report', { recursive: true });
      writeFileSync(
        `controls-report/${lang} ${place}.md`,
        [
          `| ${place} (${lang}) | what it did |`,
          '| --- | --- |',
          ...rows.map(
            ({ path, kind, did, problems }) =>
              `| ${cell(path.join(' > '))} (${kind}) | ${cell(did)}${problems.map((p) => ` **${cell(p)}**`).join('')} |`
          ),
          '',
          ...[...strange].map((text) => `- other language: ${text}`),
          '',
        ].join('\n')
      );
      expect
        .soft(rows.filter((row) => row.problems.length).map((r) => `${r.path.join(' > ')}: ${r.problems}`))
        .toEqual([]);
      expect.soft([...strange]).toEqual([]);
    });
  }
}
