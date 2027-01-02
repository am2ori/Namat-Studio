/** Every screen at every size, in both languages, holds what `check.ts` asks. */
import type { Page } from '@playwright/test';
import { checkScreen } from './check';
import { button, expect, inArea, LANGS, openSample, start, test, type Lang } from './helpers';

const SIZES = [
  { name: '360x640', viewport: { width: 360, height: 640 }, scale: 1 },
  { name: '390x844', viewport: { width: 390, height: 844 }, scale: 1 },
  { name: '844x390', viewport: { width: 844, height: 390 }, scale: 1 },
  { name: '768x1024', viewport: { width: 768, height: 1024 }, scale: 1 },
  { name: '1280x800', viewport: { width: 1280, height: 800 }, scale: 1 },
  { name: '360x640 large font', viewport: { width: 360, height: 640 }, scale: 2 },
];

type Words = [string, string];

async function screens(page: Page, lang: Lang, check: (state: string) => Promise<void>) {
  const press = (w: Words) => button(page, w[0], w[1], lang).click();
  const back = () => page.keyboard.press('Escape');
  // A sheet used for the first time is loaded first; the one under it is hidden until then.
  const shown = () => page.locator('[data-sheet]:visible').last().waitFor();
  const sheet = async (state: string) => {
    await shown();
    await check(state);
  };
  const close = async () => {
    await shown();
    while ((await page.getByRole('dialog').count()) > 0) await back();
  };

  await check('reader');
  await press(['المزيد', 'More']);
  await sheet('more');
  for (const [state, row] of [
    ['outline', ['الفهرس', 'Outline']],
    ['fields', ['حقول النموذج', 'Form fields']],
    ['copy text', ['نسخ النص', 'Copy text']],
    ['details', ['خصائص المستند', 'Document details']],
    ['settings', ['الإعدادات', 'Settings']],
  ] as [string, Words][]) {
    await press(row);
    await sheet(state);
    await back();
  }
  await press(['الإعدادات', 'Settings']);
  for (const [state, row] of [
    ['licences', ['التراخيص', 'Licences']],
    ['privacy', ['سياسة الخصوصية', 'Privacy policy']],
    ['support', ['الدعم', 'Support']],
  ] as [string, Words][]) {
    await press(row);
    await sheet(state);
    await back();
  }
  await close();

  await press(['أدوات', 'Tools']);
  await sheet('tools');
  for (const [state, row] of [
    ['watermark', ['علامة مائية', 'Watermark']],
    ['page numbers', ['ترقيم الصفحات', 'Page numbers']],
    ['smaller file', ['تصغير حجم الملف', 'Smaller file']],
    ['password', ['نسخة محمية بكلمة سر', 'Password-protected copy']],
    ['extract', ['استخراج صفحات', 'Extract pages']],
    ['export', ['تصدير', 'Export']],
  ] as [string, Words][]) {
    await press(row);
    await sheet(state);
    await back();
  }
  await close();

  await page.getByTestId('page-chip').focus(); // faded while nothing scrolls, there for a keyboard
  await page.keyboard.press('Enter');
  await sheet('go to page');
  await close();
  await page.getByRole('heading', { level: 1 }).getByRole('button').click();
  await sheet('documents');
  await close();

  await press(['بحث', 'Search']);
  await page.getByRole('searchbox').fill(lang === 'ar' ? 'سلمى' : 'Nora');
  await page.getByTestId('search-counter').waitFor();
  await check('search');
  await press(['كل النتائج', 'All results']);
  await sheet('results');
  await close();
  await back();

  await press(['تعليق', 'Comment']);
  await check('comment tools');
  await press(['مستطيل', 'Box']);
  const from = await inArea(page, 0.3, 0.45);
  const to = await inArea(page, 0.7, 0.75);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page
    .getByRole('toolbar', { name: lang === 'ar' ? 'خيارات العنصر المحدد' : 'Options of the chosen item' })
    .waitFor();
  await check('chosen mark');
  await press(['تم', 'Done']);

  await press(['توقيع وتعبئة', 'Fill & sign']);
  await check('fill tools');
  await press(['توقيع', 'Signature']);
  await sheet('signature');
  await close();
  await press(['ختم', 'Stamp']);
  await sheet('stamps');
  await close();
  await press(['تم', 'Done']);

  await press(['الصفحات', 'Pages']);
  await check('pages');
  await press(['تحديد الصفحات', 'Select pages']);
  await button(page, 'صفحة 2', 'Page 2', lang).click();
  await check('pages, choosing');
  await back();
  await back();

  await press(['المزيد', 'More']);
  await press(['عرض تقديمي', 'Presentation']);
  // The slide starts at a size of its own and glides to the size that fits once the page is drawn.
  await page.waitForFunction(() => {
    const stage = document.querySelector('[aria-label="الشريحة"], [aria-label="Slide"]');
    const slide = stage?.firstElementChild;
    if (!stage || !slide) return false;
    const gliding = slide.getAnimations().length > 0;
    return !gliding && stage.scrollWidth <= stage.clientWidth && slide.clientWidth < stage.clientWidth;
  });
  await check('presentation');
  await back();

  await back();
  await page.getByRole('heading', { name: lang === 'ar' ? 'نمط PDF' : 'Namat PDF' }).waitFor();
  await page.locator('li img').first().waitFor();
  await check('files with a recent file');
  await page.getByRole('button', { name: lang === 'ar' ? /^خيارات الملف/ : /^Options for/ }).click();
  await sheet('recent file');
  await close();
}

// Without motion nothing is caught half faded in the middle of a check.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** What can be pressed and lies, whole or in part, under a system's bar of `room` pixels on that side of the screen. */
const underTheBar = (page: Page, side: 'left' | 'right', room: number) =>
  page.evaluate(
    ([side, room]) =>
      [
        ...document.querySelectorAll(
          'button, input, select, textarea, a[href], [role="button"], [data-testid="reading-area"]'
        ),
      ]
        .filter((element) => {
          // the document moves inside its area: the area itself has to be clear
          if (element.parentElement?.closest('[data-testid="reading-area"]')) return false;
          const { left, right, top, bottom, width } = element.getBoundingClientRect();
          if (width === 0 || !(side === 'left' ? left < room : right > innerWidth - room)) return false;
          // what is covered by a sheet, or scrolled away, cannot be pressed anyway
          const on = document.elementFromPoint(
            Math.min(Math.max((left + right) / 2, 0), innerWidth - 1),
            Math.min(Math.max((top + bottom) / 2, 0), innerHeight - 1)
          );
          return on !== null && (element.contains(on) || on.contains(element));
        })
        .map((element) => element.getAttribute('aria-label') ?? element.textContent),
    [side, room] as const
  );

for (const lang of LANGS) {
  for (const side of ['left', 'right'] as const) {
    test(`on its side, nothing lies under the system's bar on the ${side} (${lang})`, async ({
      page,
      samples,
    }) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width: 844, height: 390 });
      await start(page, lang);
      const room = 48;
      await page.evaluate(
        ([side, room]) =>
          document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${room}px`),
        [side, room] as const
      );
      // asked again for a moment: a sheet comes in, and its own part of the app may have to be loaded first
      const clear = (state: string) =>
        expect
          .configure({ soft: true })
          .poll(() => underTheBar(page, side, room), { message: `${state}: under the bar`, timeout: 3000 })
          .toEqual([]);
      await clear('files, empty');
      await openSample(page, lang, samples);
      await screens(page, lang, clear);
    });
  }

  for (const size of SIZES) {
    test(`every screen holds at ${size.name} (${lang})`, async ({ page, samples }) => {
      test.setTimeout(150_000);
      await page.setViewportSize(size.viewport);
      await start(page, lang, size.scale);
      await checkScreen(page, 'files, empty');
      await openSample(page, lang, samples);
      await screens(page, lang, (state) => checkScreen(page, state));
    });
  }

  test(`dark screens keep their contrast (${lang})`, async ({ page, samples }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await start(page, lang);
    await checkScreen(page, 'files, dark');
    await openSample(page, lang, samples);
    await checkScreen(page, 'reader, dark');
    await button(page, 'المزيد', 'More', lang).click();
    await checkScreen(page, 'more, dark');
  });
}

for (const lang of LANGS)
  test(`the name of a file begins where the line below it begins, in either script (${lang})`, async ({
    page,
    samples,
  }) => {
    await start(page, lang);
    /** How far the words of an element are from the side where lines begin. */
    const indent = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          const box = el.getBoundingClientRect(); // a long name is cut off at its end
          const { left, right } = words.getBoundingClientRect();
          return document.documentElement.dir === 'rtl'
            ? innerWidth - Math.min(right, box.right)
            : Math.max(left, box.left);
        });
    for (const name of ['report.pdf', 'تقرير.pdf', `${'a long name of a report '.repeat(6)}.pdf`]) {
      await openSample(page, lang, samples, name);
      const below = await indent('[data-testid="save-state"]');
      expect(Math.abs((await indent('h1 [dir="auto"]')) - below), name).toBeLessThan(2);
    }
  });
