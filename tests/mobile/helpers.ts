import { expect, test as base, type CDPSession, type Page } from '@playwright/test';
import { makeSample, SAMPLE_NAME } from '../../scripts/mobile-sample.mjs';

export type Lang = 'ar' | 'en';
export const LANGS: Lang[] = ['ar', 'en'];

export const test = base.extend<{ errors: string[] }, { samples: Record<Lang, Buffer> }>({
  samples: [
    async ({ browser }, use) => {
      await use({ ar: await makeSample(browser, 'ar'), en: await makeSample(browser, 'en') });
    },
    { scope: 'worker' },
  ],
  // Every test fails on an error of the page, whatever else it checks.
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Opens the app. Without pickers the browser fallback saves by download, which a test can read. */
export async function start(page: Page, lang: Lang, fontScale = 1) {
  await page.addInitScript(
    ([l, scale]) => {
      if (!sessionStorage.getItem('started')) {
        localStorage.setItem('namat_lang', l as string);
        sessionStorage.setItem('started', '1');
      }
      const w = window as unknown as Record<string, unknown>;
      delete w.showSaveFilePicker;
      // The page has no file field: files come from a picker, here one that hands over what the test chose.
      w.showOpenFilePicker = async () => {
        const chosen = (w.__chosen ?? []) as { name: string; base64: string }[];
        w.__picked = ((w.__picked as number) ?? 0) + 1;
        w.__chosen = [];
        return chosen.map(({ name, base64 }) => {
          const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, {
            type: 'application/pdf',
          });
          return { name, getFile: async () => file };
        });
      };
      // The large system font, as the web views of phones apply it: the root size grows.
      if (scale !== 1)
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.fontSize = `${16 * (scale as number)}px`;
        });
    },
    [lang, fontScale] as const
  );
  await page.goto('/');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
}

/** What the next picker hands over. */
export async function choose(page: Page, files: { name: string; bytes: Buffer }[]) {
  await page.evaluate(
    (chosen) => {
      (window as unknown as { __chosen: unknown }).__chosen = chosen;
    },
    files.map((f) => ({ name: f.name, base64: f.bytes.toString('base64') }))
  );
}

/** Opens files as a person does: the button on the start, or "open another file" among the open documents. */
export async function openFiles(page: Page, lang: Lang, files: { name: string; bytes: Buffer }[]) {
  await choose(page, files);
  const start = page.getByRole('button', { name: lang === 'ar' ? 'فتح ملف' : 'Open a file', exact: true });
  if (await start.isVisible()) await start.click();
  else {
    await page.getByRole('heading', { level: 1 }).getByRole('button').click();
    await page
      .getByRole('button', { name: lang === 'ar' ? 'فتح ملف آخر' : 'Open another file', exact: true })
      .click();
  }
}

export async function openSample(page: Page, lang: Lang, samples: Record<Lang, Buffer>, name?: string) {
  const file = name ?? SAMPLE_NAME[lang];
  await openFiles(page, lang, [{ name: file, bytes: samples[lang] }]);
  // This document, not one that was open before.
  await expect(page.getByRole('heading', { level: 1 })).toContainText(file.replace(/\.pdf$/i, ''));
  await page.getByTestId('page-chip').waitFor();
  await drawn(page);
}

export async function drawn(page: Page, pageNumber = 1) {
  await page.waitForFunction((n) => {
    const canvas = document.querySelector<HTMLCanvasElement>(`[data-page-number="${n}"] canvas`);
    return Boolean(canvas && canvas.width > 0);
  }, pageNumber);
}

export const button = (page: Page, ar: string, en: string, lang: Lang) =>
  page.getByRole('button', { name: lang === 'ar' ? ar : en, exact: true });

export const marks = (page: Page) => page.locator('[data-testid="reading-area"] [data-annotation-id]');

/** Real touches, as the screen reports them: they scroll, pinch and cancel as a finger does. */
export async function touch(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  type Point = { x: number; y: number; id?: number };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return {
    send,
    async drag(from: Point, to: Point, steps = 8) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', [
          { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
        ]);
      }
      await send('touchEnd', []);
    },
    /** A pen: the browser is told that the pointer is one. */
    async pen(from: Point, to: Point, steps = 8) {
      const event = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', p: Point) =>
        cdp.send('Input.dispatchMouseEvent', {
          type,
          x: p.x,
          y: p.y,
          button: 'left',
          buttons: type === 'mouseReleased' ? 0 : 1,
          clickCount: 1,
          pointerType: 'pen',
        });
      await event('mousePressed', from);
      for (let i = 1; i <= steps; i++) {
        await event('mouseMoved', {
          x: from.x + ((to.x - from.x) * i) / steps,
          y: from.y + ((to.y - from.y) * i) / steps,
        });
      }
      await event('mouseReleased', to);
    },
  };
}

/** A point inside the reading area, as parts of its width and height. */
export async function inArea(page: Page, x: number, y: number) {
  const box = (await page.getByTestId('reading-area').boundingBox())!;
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}
