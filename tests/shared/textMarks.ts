/** Documents with much typed text, and what the screen and the file make of it: for both interfaces. */
import { PDFDocument } from 'pdf-lib';
import type { Page } from '@playwright/test';
import { attachEditableMetadataToPdf } from '../../src/services/editablePdf';
import type { PdfAnnotation, PdfFormField } from '../../src/types/pdf';

const A4: [number, number] = [595.28, 841.89];

const SENTENCE = {
  en: 'The garden club met on Tuesday and agreed to plant beans and marigolds along the south wall before the rain. ',
  ar: 'اجتمع نادي الحديقة يوم الثلاثاء واتفق الأعضاء على زراعة الفاصوليا والقطيفة على امتداد الجدار الجنوبي قبل المطر. ',
};

/** About so many letters, in whole words. */
export function words(lang: 'ar' | 'en', letters: number): string {
  let text = '';
  while (text.length < letters) text += SENTENCE[lang];
  return text.slice(0, text.lastIndexOf(' ', letters)).trim();
}

export const textsOf = (lang: 'ar' | 'en') => [
  lang === 'ar' ? 'موعدنا الأحد' : 'See you Sunday',
  `${words(lang, 90)}\n\n${words(lang, 90)}`,
  words(lang, 1500),
];

const mark = (
  id: string,
  type: 'text' | 'note',
  text: string,
  place: Pick<PdfAnnotation, 'x' | 'y' | 'width' | 'height'>
): PdfAnnotation => ({
  id,
  pageNumber: 1,
  type,
  text,
  color: '#0f172a',
  opacity: 1,
  strokeWidth: 2,
  fontSize: type === 'text' ? 16 : 14,
  noteTitle: type === 'note' ? 'Note' : undefined,
  createdAt: 1,
  ...place,
});

/**
 * One page with a short, a middling and a long text box and note, all as low as an older version left them: one line
 * high. The long ones stand near the lower edge.
 */
export function marksOf(lang: 'ar' | 'en'): PdfAnnotation[] {
  const [short, middle, long] = textsOf(lang);
  const low = { height: 0.055 };
  return [
    mark('t-short', 'text', short, { x: 0.05, y: 0.05, width: 0.34, ...low }),
    mark('t-middle', 'text', middle, { x: 0.55, y: 0.05, width: 0.34, ...low }),
    mark('t-long', 'text', long, { x: 0.05, y: 0.92, width: 0.9, ...low }),
    mark('n-short', 'note', short, { x: 0.05, y: 0.2, width: 0.36, height: 0.15 }),
    mark('n-middle', 'note', middle, { x: 0.55, y: 0.3, width: 0.36, height: 0.15 }),
    mark('n-long', 'note', long, { x: 0.05, y: 0.8, width: 0.9, height: 0.15 }),
  ];
}

export async function documentWith(
  annotations: PdfAnnotation[],
  options: { rotate?: number } = {}
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(A4);
  if (options.rotate) {
    const { degrees } = await import('pdf-lib');
    page.setRotation(degrees(options.rotate));
  }
  await attachEditableMetadataToPdf(
    doc,
    annotations,
    [] as PdfFormField[],
    { enabled: false, text: '', color: '#000000', opacity: 0.2, fontSize: 40, diagonal: true },
    { enabled: false, position: 'bottom-center', format: 'arabic' },
    { title: 'marks', author: '', subject: '', keywords: '' }
  );
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** A form with a narrow one-line field and a small field for several lines. */
export async function formDocument(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage(A4);
  const form = doc.getForm();
  const line = form.createTextField('line');
  line.addToPage(page, { x: 60, y: 700, width: 200, height: 22 });
  const several = form.createTextField('several');
  several.enableMultiline();
  several.addToPage(page, { x: 60, y: 540, width: 200, height: 70 });
  return Buffer.from(await doc.save());
}

type Written = { text: string; size: number };
type Spy = Window & { __written: Written[] };

/** Notes what is written on a canvas, from the top of its line or in the middle of it: the typed text of the file. */
export async function spyOnWriting(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Spy;
    w.__written = [];
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, max) {
      // The file is painted at more than a pixel to a point; the small pictures in the lists of pages at far less.
      if (this.getTransform().a >= 1)
        w.__written.push({ text, size: Number(/([\d.]+)px/.exec(this.font)?.[1]) });
      return fill.call(this, text, x, y, max);
    };
  });
}

export const forgetWritten = (page: Page) =>
  page.evaluate(() => void ((window as unknown as Spy).__written = []));
export const written = (page: Page) => page.evaluate(() => (window as unknown as Spy).__written);

/** The lines each mark shows, in the order of the marks on the page. */
export const linesShown = (page: Page) =>
  page
    .locator('[data-annotation-id]')
    .evaluateAll((marks) =>
      marks.map((m) => [...m.querySelectorAll('[data-mark-line]')].map((l) => l.textContent ?? ''))
    );

export const scaleOfPage = async (page: Page) =>
  (await page.locator('[data-page-number="1"]').first().boundingBox())!.width / A4[0];

/** Zooms as Ctrl with the wheel does, until the page is at this scale. */
export async function zoomTo(page: Page, target: number) {
  for (let i = 0; i < 40; i++) {
    const scale = await scaleOfPage(page);
    if (Math.abs(scale - target) < 0.02) return;
    await page.evaluate(
      (deltaY) => window.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY, cancelable: true })),
      -(target - scale) / 0.0015
    );
    await page.waitForFunction(
      ([before, width]) =>
        document.querySelector('[data-page-number="1"]')!.getBoundingClientRect().width / width !== before,
      [scale, A4[0]]
    );
  }
  throw new Error(`Could not zoom to ${target}`);
}

export const allWords = (text: string) => text.split(/\s+/).filter(Boolean);
