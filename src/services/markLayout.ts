/**
 * Where typed text goes: the lines of a text box, a note or a form field, worked out once, in page points and with the
 * fonts of the file. The screen shows these lines, scaled; the writer draws these lines. Nothing typed is cut off: a box
 * of the page grows to hold its text, and a field of a form, whose box belongs to the form, gets smaller letters.
 */
import type { PdfAnnotation, PdfFormField } from '../types/pdf';
import { detectTextDirection, wrapTextLines, type TextDirection } from './textLayout';

/** The width of a text set in a CSS font shorthand, in the unit of the font size. */
export type Measure = (text: string, font: string) => number;

export const LINE_HEIGHT = 1.375;
export const TEXT_PADDING = 4;
export const NOTE_PADDING = 6;
export const NOTE_HEADER = 24;
export const FIELD_LINE_HEIGHT = 1.32;
/** Left and right of the text of a field, together. */
export const FIELD_PADDING = 8;
export const FIELD_TOP = 3;
/** Letters of a form field do not get smaller than this: below it nobody reads them on paper. */
export const FIELD_MIN_SIZE = 6;

export const textFont = (size: number) => `700 ${size}px "Tajawal", "Cairo", sans-serif`;
export const noteFont = (size: number) => `700 ${size}px "Tajawal", sans-serif`;
export const fieldFont = (size: number) => `700 ${size}px "Tajawal", "Cairo", "Arial", sans-serif`;

export interface TextBoxLayout {
  /** The box as shown and drawn, in page points. The stored one when the text fits in it. */
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  direction: TextDirection;
  fontSize: number;
  lineHeight: number;
  padding: number;
  /** Height of the strip above the text: a note's title. */
  header: number;
  /** The text is taller than the page, even from its top edge. */
  cut: boolean;
}

export function layoutTextBox(
  ann: Pick<PdfAnnotation, 'type' | 'x' | 'y' | 'width' | 'height' | 'text' | 'fontSize'>,
  pageWidth: number,
  pageHeight: number,
  measure: Measure
): TextBoxLayout {
  const isNote = ann.type === 'note';
  const fontSize = ann.fontSize || (isNote ? 13 : 18);
  const font = isNote ? noteFont(fontSize) : textFont(fontSize);
  const padding = isNote ? NOTE_PADDING : TEXT_PADDING;
  const header = isNote ? NOTE_HEADER : 0;
  const text = ann.text ?? '';
  const x = ann.x * pageWidth;
  const width = ann.width * pageWidth;
  const lines = text ? wrapTextLines(text, Math.max(10, width - padding * 2), (s) => measure(s, font)) : [];
  const lineHeight = fontSize * LINE_HEIGHT;
  const needed = lines.length ? header + padding * 2 + lines.length * lineHeight : 0;
  const stored = ann.height * pageHeight;
  let y = ann.y * pageHeight;
  let height = stored;
  // A hair of rounding is no reason to move or grow a box.
  if (needed > stored + 0.01) {
    height = Math.min(needed, pageHeight);
    y = Math.max(0, Math.min(y, pageHeight - height));
  }
  return {
    x,
    y,
    width,
    height,
    lines,
    direction: detectTextDirection(text),
    fontSize,
    lineHeight,
    padding,
    header,
    cut: needed > pageHeight + 0.01,
  };
}

/** Width and height of a field's box as its words see them: swapped when they run up or down the screen. */
export function uprightSize(
  field: Pick<PdfFormField, 'turn'>,
  width: number,
  height: number
): [number, number] {
  return (field.turn ?? 0) % 180 ? [height, width] : [width, height];
}

/** The size a field's letters have when its value fits: the form's own, or one that suits the box. */
export function fieldStartSize(
  field: Pick<PdfFormField, 'fontSize' | 'multiline' | 'multiple'>,
  boxHeight: number
): number {
  if (field.fontSize && field.fontSize > 0) return Math.min(field.fontSize, boxHeight * 0.78);
  return takesLines(field) ? 12 : Math.max(8.5, Math.min(15, boxHeight * 0.6));
}

/** What a field shows for its value: of a list, the words of the choice. */
export function shownFieldText(field: PdfFormField): string {
  const value = String(field.value ?? '');
  if (field.fieldType !== 'select') return value;
  const words = (one: string) =>
    field.options?.find((o) => o.exportValue === one || o.displayValue === one)?.displayValue ?? one;
  return field.multiple ? value.split('\n').map(words).join('\n') : words(value);
}

/** Whether the words of a field stand on several lines. */
export const takesLines = (field: Pick<PdfFormField, 'multiline' | 'multiple'>) =>
  Boolean(field.multiline || field.multiple);

export interface FieldTextLayout {
  fontSize: number;
  /** One line, unless the field takes several. */
  lines: string[];
  /** The value does not fit at the smallest size. */
  cut: boolean;
}

export function fitFieldText(
  field: Pick<PdfFormField, 'fontSize' | 'multiline' | 'multiple' | 'comb' | 'maxLen'>,
  text: string,
  boxWidth: number,
  boxHeight: number,
  measure: Measure
): FieldTextLayout {
  const start = fieldStartSize(field, boxHeight);
  const smallest = Math.min(start, FIELD_MIN_SIZE);
  const comb = Boolean(field.comb && field.maxLen && !takesLines(field));

  const at = (size: number): FieldTextLayout => {
    const width = (s: string) => measure(s, fieldFont(size));
    if (comb) {
      const cell = boxWidth / field.maxLen!;
      const chars = Array.from(text);
      return {
        fontSize: size,
        lines: [text],
        cut: chars.length > field.maxLen! || chars.some((c) => width(c) > cell),
      };
    }
    if (!takesLines(field)) {
      return { fontSize: size, lines: [text], cut: width(text) > boxWidth - FIELD_PADDING };
    }
    const lines = wrapTextLines(text, Math.max(20, boxWidth - FIELD_PADDING), width);
    const tall = FIELD_TOP + (lines.length - 1) * size * FIELD_LINE_HEIGHT + size;
    // A box lower than one line shows one line as it always did.
    return { fontSize: size, lines, cut: lines.length > 1 && tall > boxHeight };
  };

  let size = start;
  let fit = at(size);
  while (fit.cut && size > smallest) {
    size = Math.max(smallest, size - 0.5);
    fit = at(size);
  }
  return fit;
}

/**
 * Letters as wide as their size asks for, at every size. Otherwise Chrome on Linux rounds each letter to whole pixels (up
 * to version 153 at least), and a line that fits at one zoom is a few per cent too wide at another. Words on the page
 * have the same from `index.css`. A canvas forgets it when its size is set.
 */
export function withEvenLetters(ctx: CanvasRenderingContext2D): CanvasRenderingContext2D {
  ctx.textRendering = 'geometricPrecision';
  return ctx;
}

let context: CanvasRenderingContext2D | null = null;

/** Measures with a canvas of its own, as the writer's canvas draws. Needs the fonts to be loaded. */
export const measureOnCanvas: Measure = (text, font) => {
  if (!context) {
    context = document.createElement('canvas').getContext('2d');
    if (!context) return 0;
    withEvenLetters(context);
  }
  context.font = font;
  return context.measureText(text).width;
};

/** The pages on which the writer could not get all the text into the picture of the page, since it was last asked. */
export const cutText = {
  pages: new Set<number>(),
  take(): number[] {
    const pages = [...cutText.pages];
    cutText.pages.clear();
    return pages;
  },
};

export const cutBoxWarning = (page: number, lang: 'ar' | 'en'): string =>
  lang === 'ar'
    ? `النص في الصفحة ${page} أطول من الصفحة، فلا يظهر آخره في الملف. اختصره أو وسّع المربع أو صغّر الخط`
    : `The text on page ${page} is longer than the page, so its end does not show in the file. Shorten it, widen the box or make the letters smaller`;

export const cutFieldWarning = (page: number, lang: 'ar' | 'en'): string =>
  lang === 'ar'
    ? `نص أطول من حقله في الصفحة ${page}، فلا يظهر آخره في الملف. اختصره`
    : `A text is too long for its field on page ${page}, so its end does not show in the file. Shorten it`;

export const cutSavedWarning = (pages: number[], lang: 'ar' | 'en'): string =>
  lang === 'ar'
    ? `تنبيه: لم يظهر كل النص في الملف (الصفحة ${pages.join('، ')}). اختصره أو صغّر خطه ثم احفظ`
    : `Not all of the text shows in the file (page ${pages.join(', ')}). Shorten it or make it smaller, then save again`;
