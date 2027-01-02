/**
 * Everything that changes or writes a PDF: exporting with the edits, the page operations, passwords. This file and
 * pdf-lib (~380 KB) are only needed once a document is edited or saved. They are loaded on first use
 * (`loadPdfWriter` in `pdfEngine.ts`), so opening and viewing a file does not pay for them (see the bundle budget in
 * `scripts/check-bundle-size.mjs`).
 */
import { addedFileError } from './addedFile';
import { carryPages } from './carryPages';
import type { PDFDocument, SaveOptions } from 'pdf-lib';
import type {
  PdfAnnotation,
  PdfFormField,
  WatermarkSettings,
  PageNumberSettings,
  PdfDocumentMetadata,
} from '../types/pdf';
import { ensureArabicFontsLoaded } from './fonts';
import { computeArrowGeometry, getArrowEndpoints } from './annotationGeometry';
import {
  cutText,
  FIELD_LINE_HEIGHT,
  FIELD_TOP,
  fieldFont,
  fitFieldText,
  layoutTextBox,
  measureOnCanvas,
  NOTE_HEADER,
  noteFont,
  shownFieldText,
  takesLines,
  uprightSize,
  textFont,
  type TextBoxLayout,
  withEvenLetters,
} from './markLayout';
import { formIntoPages, writeFormAnswers } from './formAnswers';
import { readDetails, writeDetails } from './docDetails';
import {
  viewBoxOf,
  visualToPdfPoint,
  type ExtractedEditablePdf,
  type SavedFormFieldValue,
} from './editablePdf';
import { hiddenTextWriter, type WordRun } from './hiddenText';
import { tilesFor, type Area } from './overlayTiles';
import { detectTextDirection, visualOrderRtl } from './textLayout';
import { NAMAT_OVERLAY_KEY } from './editsMarker';
import { pageNumberDir, pageNumberText } from './pageNumberText';
import { fitText, WATERMARK_TURN, watermarkFont, watermarkSize } from './fitText';
import { InvalidPdfOutputError } from './pdfOutputError';

export const loadPdfLib = () => import('pdf-lib');
const loadEditablePdf = () => import('./editablePdf');

export const saveWithoutLeftovers = async (doc: PDFDocument, options?: SaveOptions) =>
  (await loadEditablePdf()).saveWithoutLeftovers(doc, options);

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Draws the lines of a text box or note where `markLayout` put them, as the screen shows them. The block runs
 * right-to-left or left-to-right by its first letter. The caller sets font, colour and baseline.
 */
function drawTextBox(ctx: CanvasRenderingContext2D, box: TextBoxLayout): void {
  const isRtl = box.direction === 'rtl';
  ctx.direction = box.direction;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';

  const textX = isRtl ? box.x + box.width - box.padding : box.x + box.padding;
  const textY = box.y + box.header + box.padding;

  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.width, box.height);
  ctx.clip();
  box.lines.forEach((line, idx) => {
    ctx.fillText(line, textX, textY + idx * box.lineHeight);
  });
  ctx.restore();
}

/** A picture of a part of a page's marks, and where it lies on the page as shown, in points from its top left. */
export interface OverlayTile extends Area {
  png: Uint8Array;
}

/** What can put ink on the page: a mark, a field, the watermark, the page number; and where it can. */
type Inked = PdfAnnotation | PdfFormField | 'watermark' | 'pageNumber';

function inkedAreas(
  width: number,
  height: number,
  annotations: PdfAnnotation[],
  fields: PdfFormField[],
  watermark: WatermarkSettings | null,
  pageNumber: PageNumberSettings | null
): Map<Inked, Area> {
  const areas = new Map<Inked, Area>();
  const add = (what: Inked, x: number, y: number, w: number, h: number, margin: number) =>
    areas.set(what, { x: x - margin, y: y - margin, width: w + margin * 2, height: h + margin * 2 });
  const through = (what: Inked, points: { x: number; y: number }[], margin: number) => {
    const xs = points.map((p) => p.x * width);
    const ys = points.map((p) => p.y * height);
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    add(what, x, y, Math.max(...xs) - x, Math.max(...ys) - y, margin);
  };

  for (const ann of annotations) {
    const stroke = ann.strokeWidth || 3;
    if (ann.type === 'text' || ann.type === 'note') {
      const box = layoutTextBox(ann, width, height, measureOnCanvas);
      add(ann, box.x, box.y, box.width, box.height, 4);
    } else if ((ann.type === 'pen' || ann.type === 'highlight') && ann.points && ann.points.length > 1) {
      through(ann, ann.points, (ann.strokeWidth || 18) + 2);
    } else if (ann.type === 'arrow') {
      const { start, end } = getArrowEndpoints(ann);
      through(ann, [start, end], stroke * 6 + 12); // the head is wider than the line
    } else {
      add(ann, ann.x * width, ann.y * height, ann.width * width, ann.height * height, stroke + 2);
    }
  }
  // A tick of a very small box is drawn larger than the box.
  for (const f of fields) add(f, f.x * width, f.y * height, f.width * width, f.height * height, 10);
  if (watermark) {
    // As wide as its letters can be, and turned: the square around it in any direction.
    const size = watermarkSize(watermark, width, height);
    const reach = measureOnCanvas(watermark.text, watermarkFont(size)) + size * 2;
    add('watermark', width / 2 - reach / 2, height / 2 - reach / 2, reach, reach, 0);
  }
  if (pageNumber) {
    // A line of small print along the top or the foot.
    add('pageNumber', 0, pageNumber.position === 'top-center' ? 8 : height - 40, width, 32, 0);
  }
  return areas;
}

/** The title of a note, in smaller letters where the note is narrower than it. */
const noteTitle = (ann: PdfAnnotation, width: number) => {
  const text = ann.noteTitle || 'ملاحظة';
  return {
    text,
    size: fitText(text, { width: Math.max(width - 16, width / 2), height: NOTE_HEADER, size: 11 }, noteFont)
      .size,
  };
};

const isBlank = (pixels: Uint8ClampedArray) => {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 0) return false;
  return true;
};

/**
 * Render an entire page's interactive form fields + custom annotations + watermark + page numbers
 * onto offscreen high-DPI transparent PNGs, one for each part of the page that has something on it, taking into account
 * the visual rotation of the PDF page so exported and printed PDFs match the screen 100% with full Arabic shaping!
 */
async function renderOverlay(
  visualWidthPt: number,
  visualHeightPt: number,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumberConfig: PageNumberSettings,
  currentPage: number,
  totalPages: number,
  /** Fields that are painted elsewhere, whose words are wanted under the page all the same. */
  unpainted: PdfFormField[] = [],
  /** Pixels of the pictures for a point of the page. A small picture of the page asks for fewer. */
  scale = 2.5
): Promise<Overlay | null> {
  const activeFormFields = formFields.filter((f) => {
    if (f.fieldType === 'checkbox' || f.fieldType === 'radio') {
      return f.value === true;
    }
    return String(f.value ?? '').trim().length > 0;
  });

  const hasAnnotations = annotations.length > 0;
  const hasFormValues = activeFormFields.length > 0;
  const hasWatermark = watermark.enabled && watermark.text.trim().length > 0;
  const hasPageNumber = pageNumberConfig.enabled;

  if (!hasAnnotations && !hasFormValues && !hasWatermark && !hasPageNumber && unpainted.length === 0) {
    return null;
  }

  const areas = inkedAreas(
    visualWidthPt,
    visualHeightPt,
    annotations,
    activeFormFields,
    hasWatermark ? watermark : null,
    hasPageNumber ? pageNumberConfig : null
  );
  /** Draws what reaches into `part` of the page (in points). */
  const paint = async (ctx: CanvasRenderingContext2D, part: Area) => {
    const reaches = (what: Inked) => {
      const area = areas.get(what)!;
      return (
        area.x < part.x + part.width &&
        part.x < area.x + area.width &&
        area.y < part.y + part.height &&
        part.y < area.y + area.height
      );
    };
    // 1. Draw Watermark if enabled
    if (hasWatermark && reaches('watermark')) {
      ctx.save();
      ctx.globalAlpha = watermark.opacity;
      ctx.fillStyle = watermark.color;
      ctx.direction = /[\u0600-\u06FF]/.test(watermark.text) ? 'rtl' : 'ltr';
      ctx.font = watermarkFont(watermarkSize(watermark, visualWidthPt, visualHeightPt));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.translate(visualWidthPt / 2, visualHeightPt / 2);
      if (watermark.diagonal) {
        ctx.rotate((WATERMARK_TURN * Math.PI) / 180);
      }
      ctx.fillText(watermark.text, 0, 0);
      ctx.restore();
    }

    // 2. Draw all filled Interactive Form Fields (AcroForm values)
    for (const field of activeFormFields.filter(reaches)) {
      const [fw, fh] = uprightSize(field, field.width * visualWidthPt, field.height * visualHeightPt);
      ctx.save();
      // Drawn upright about the middle of its box, then turned as the words of the field are.
      ctx.translate(
        (field.x + field.width / 2) * visualWidthPt,
        (field.y + field.height / 2) * visualHeightPt
      );
      ctx.rotate(((field.turn ?? 0) * Math.PI) / 180);
      const [fx, fy] = [-fw / 2, -fh / 2];

      if (field.fieldType === 'checkbox') {
        if (field.value === true) {
          const checkSize = Math.max(9, Math.min(fw, fh) * 0.82);
          ctx.fillStyle = '#0f172a';
          ctx.font = `800 ${checkSize}px "Tajawal", "Arial", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✓', fx + fw / 2, fy + fh / 2 + 0.5);
        }
      } else if (field.fieldType === 'radio') {
        if (field.value === true) {
          const radius = Math.max(2.5, Math.min(fw, fh) * 0.28);
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(fx + fw / 2, fy + fh / 2, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (field.fieldType === 'text' || field.fieldType === 'select') {
        const textVal = shownFieldText(field);

        if (textVal.trim().length > 0) {
          ctx.beginPath();
          ctx.rect(fx, fy, fw, fh);
          ctx.clip();

          const isRtl = /[\u0600-\u06FF]/.test(textVal);
          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.fillStyle = '#0f172a';

          const fit = fitFieldText(field, textVal, fw, fh, measureOnCanvas);
          if (fit.cut) cutText.pages.add(currentPage);
          const computedFontSize = fit.fontSize;

          ctx.font = fieldFont(computedFontSize);

          if (field.comb && field.maxLen && field.maxLen > 0 && !field.multiline) {
            const cellW = fw / field.maxLen;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const typed = Array.from(textVal).slice(0, field.maxLen);
            // Right to left the cells fill from the right, and a number still reads from its left.
            const chars = isRtl ? visualOrderRtl(typed.join('')) : typed;
            const first = isRtl ? field.maxLen - chars.length : 0;
            chars.forEach((ch, idx) => {
              ctx.fillText(ch, fx + (first + idx) * cellW + cellW / 2, fy + fh / 2);
            });
          } else if (!takesLines(field)) {
            const align = field.textAlignment || (isRtl ? 'right' : 'left');
            ctx.textAlign = align;
            ctx.textBaseline = 'middle';
            const textX = align === 'center' ? fx + fw / 2 : align === 'right' ? fx + fw - 4 : fx + 4;
            ctx.fillText(textVal, textX, fy + fh / 2);
          } else {
            const align = field.textAlignment || (isRtl ? 'right' : 'left');
            ctx.textAlign = align;
            ctx.textBaseline = 'top';
            const textX = align === 'center' ? fx + fw / 2 : align === 'right' ? fx + fw - 4 : fx + 4;
            const lineHeight = computedFontSize * FIELD_LINE_HEIGHT;
            fit.lines.forEach((line, idx) => {
              ctx.fillText(line, textX, fy + FIELD_TOP + idx * lineHeight);
            });
          }
        }
      }

      ctx.restore();
    }

    // 3. Draw all custom page annotations in order
    for (const ann of annotations.filter(reaches)) {
      const x = ann.x * visualWidthPt;
      const y = ann.y * visualHeightPt;
      const w = ann.width * visualWidthPt;
      const h = ann.height * visualHeightPt;

      ctx.save();
      ctx.globalAlpha = ann.opacity ?? 1;

      if (ann.type === 'whiteout') {
        ctx.fillStyle = ann.backgroundColor || '#ffffff';
        ctx.fillRect(x, y, w, h);
      } else if (ann.type === 'highlight') {
        ctx.fillStyle = ann.color || '#facc15';
        ctx.globalAlpha = ann.markStyle ? 1 : 0.38;
        if (ann.points && ann.points.length > 1) {
          ctx.strokeStyle = ann.color || '#facc15';
          ctx.lineWidth = ann.strokeWidth || 18;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ann.points.forEach((pt, idx) => {
            const px = pt.x * visualWidthPt;
            const py = pt.y * visualHeightPt;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
        } else if (ann.markStyle) {
          ctx.globalAlpha = 1;
          const lineY = ann.markStyle === 'strikeout' ? y + h / 2 : y + h;
          ctx.strokeStyle = ann.color || '#dc2626';
          ctx.lineWidth = Math.max(1, h * 0.07);
          ctx.beginPath();
          ctx.moveTo(x, lineY);
          ctx.lineTo(x + w, lineY);
          ctx.stroke();
        } else {
          ctx.fillRect(x, y, w, h);
        }
      } else if (ann.type === 'rect') {
        if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
          ctx.fillStyle = ann.backgroundColor;
          ctx.fillRect(x, y, w, h);
        }
        // The line lies inside the box, as on the screen.
        const line = Math.min(ann.strokeWidth || 3, w, h);
        ctx.strokeStyle = ann.color || '#2563eb';
        ctx.lineWidth = line;
        ctx.strokeRect(x + line / 2, y + line / 2, w - line, h - line);
      } else if (ann.type === 'circle') {
        const line = Math.min(ann.strokeWidth || 3, w, h);
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, (w - line) / 2, (h - line) / 2, 0, 0, Math.PI * 2);
        if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
          ctx.fillStyle = ann.backgroundColor;
          ctx.fill();
        }
        ctx.strokeStyle = ann.color || '#2563eb';
        ctx.lineWidth = line;
        ctx.stroke();
      } else if (ann.type === 'pen') {
        if (ann.points && ann.points.length > 1) {
          ctx.strokeStyle = ann.color || '#1e40af';
          ctx.lineWidth = ann.strokeWidth || 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ann.points.forEach((pt, idx) => {
            const px = pt.x * visualWidthPt;
            const py = pt.y * visualHeightPt;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
        }
      } else if (ann.type === 'arrow') {
        // Same geometry as on screen (annotationGeometry), in page points
        const { start, end } = getArrowEndpoints(ann);
        const g = computeArrowGeometry(start, end, visualWidthPt, visualHeightPt, ann.strokeWidth || 3);
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.fillStyle = ann.color || '#dc2626';
        ctx.lineWidth = ann.strokeWidth || 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(g.line.x1, g.line.y1);
        ctx.lineTo(g.line.x2, g.line.y2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(g.head[0][0], g.head[0][1]);
        ctx.lineTo(g.head[1][0], g.head[1][1]);
        ctx.lineTo(g.head[2][0], g.head[2][1]);
        ctx.closePath();
        ctx.fill();
      } else if (ann.type === 'text') {
        const box = layoutTextBox(ann, visualWidthPt, visualHeightPt, measureOnCanvas);
        if (box.cut) cutText.pages.add(currentPage);
        if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
          ctx.fillStyle = ann.backgroundColor;
          ctx.beginPath();
          ctx.roundRect(x, box.y, w, box.height, 6);
          ctx.fill();
        }
        ctx.fillStyle = ann.color || '#0f172a';
        ctx.font = textFont(box.fontSize);
        drawTextBox(ctx, box);
      } else if (ann.type === 'note') {
        const box = layoutTextBox(ann, visualWidthPt, visualHeightPt, measureOnCanvas);
        if (box.cut) cutText.pages.add(currentPage);
        ctx.fillStyle = '#fef08a';
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, box.y, w, box.height, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.roundRect(x, box.y, w, NOTE_HEADER, [8, 8, 0, 0]);
        ctx.fill();

        ctx.direction = 'rtl';
        ctx.fillStyle = '#854d0e';
        const title = noteTitle(ann, w);
        ctx.font = noteFont(title.size);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(title.text, x + w - 8, box.y + NOTE_HEADER / 2);

        ctx.fillStyle = '#1e293b';
        ctx.font = noteFont(box.fontSize);
        drawTextBox(ctx, box);
      } else if (
        (ann.type === 'signature' || ann.type === 'stamp' || ann.type === 'image') &&
        ann.imageDataUrl
      ) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            // Whole and in its own shape in the middle of its box, as on the screen (`object-contain`).
            const fit = Math.min(w / img.width, h / img.height);
            const [shownW, shownH] = [img.width * fit, img.height * fit];
            ctx.drawImage(img, x + (w - shownW) / 2, y + (h - shownH) / 2, shownW, shownH);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = ann.imageDataUrl!;
        });
      }

      ctx.restore();
    }

    // 4. Draw Page Number if enabled
    if (hasPageNumber && reaches('pageNumber')) {
      ctx.save();
      ctx.fillStyle = '#475569';
      ctx.direction = pageNumberDir(pageNumberConfig.format);
      ctx.font = '700 12px "Tajawal", "Cairo", sans-serif';
      const label = pageNumberText(pageNumberConfig.format, currentPage, totalPages);

      let px = visualWidthPt / 2;
      let py = visualHeightPt - 22;
      ctx.textAlign = 'center';

      if (pageNumberConfig.position === 'bottom-right') {
        px = visualWidthPt - 36;
        ctx.textAlign = 'right';
      } else if (pageNumberConfig.position === 'bottom-left') {
        px = 36;
        ctx.textAlign = 'left';
      } else if (pageNumberConfig.position === 'top-center') {
        py = 24;
      }

      ctx.fillText(label, px, py);
      ctx.restore();
    }
  };

  const tiles: OverlayTile[] = [];
  const canvas = document.createElement('canvas');
  try {
    for (const tile of tilesFor([...areas.values()], visualWidthPt, visualHeightPt, scale)) {
      canvas.width = tile.width;
      canvas.height = tile.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('No canvas to draw on');
      withEvenLetters(ctx).setTransform(scale, 0, 0, scale, -tile.x, -tile.y);
      await paint(ctx, {
        x: tile.x / scale,
        y: tile.y / scale,
        width: tile.width / scale,
        height: tile.height / scale,
      });
      if (isBlank(ctx.getImageData(0, 0, tile.width, tile.height).data)) continue;
      tiles.push({
        x: tile.x / scale,
        y: tile.y / scale,
        width: tile.width / scale,
        height: tile.height / scale,
        png: dataUrlToUint8Array(canvas.toDataURL('image/png')),
      });
    }
  } finally {
    canvas.width = 0; // its memory goes at once
    canvas.height = 0;
  }
  return {
    tiles,
    words: wordsOf(visualWidthPt, visualHeightPt, annotations, [...activeFormFields, ...unpainted]),
  };
}

/**
 * The words of what is painted on a page, where it is painted, for `hiddenText`. Not the watermark or the page number:
 * a search for one of their words would find every page.
 */
function wordsOf(
  width: number,
  height: number,
  annotations: PdfAnnotation[],
  fields: PdfFormField[]
): WordRun[] {
  const runs: WordRun[] = [];
  const add = (text: string, font: string, size: number, baseline: number, place: (w: number) => number) => {
    if (!text.trim()) return;
    const measured = measureOnCanvas(text, font);
    runs.push({
      text,
      x: place(measured),
      y: baseline,
      size,
      width: measured,
      rtl: detectTextDirection(text) === 'rtl',
    });
  };

  for (const ann of annotations) {
    const [x, y, w, h] = [ann.x * width, ann.y * height, ann.width * width, ann.height * height];
    if (ann.type === 'text' || ann.type === 'note') {
      const box = layoutTextBox(ann, width, height, measureOnCanvas);
      if (ann.type === 'note') {
        const title = noteTitle(ann, w);
        add(
          title.text,
          noteFont(title.size),
          title.size,
          box.y + NOTE_HEADER / 2 + 4,
          (m) => box.x + w - 8 - m
        );
      }
      const font = ann.type === 'note' ? noteFont(box.fontSize) : textFont(box.fontSize);
      box.lines.forEach((line, i) => {
        const top = box.y + box.header + box.padding + i * box.lineHeight;
        if (top > box.y + box.height) return;
        add(line, font, box.fontSize, top + box.fontSize * 0.8, (m) =>
          box.direction === 'rtl' ? box.x + box.width - box.padding - m : box.x + box.padding
        );
      });
    } else if (ann.type === 'stamp' && ann.text) {
      // The stamp is a picture: its words lie across its middle, no wider than it.
      ann.text.split('\n').forEach((line, i) => {
        if (!line.trim()) return;
        const size = h * (i === 0 ? 0.2 : 0.1);
        const measured = Math.min(w * 0.9, measureOnCanvas(line, textFont(size)));
        runs.push({
          text: line,
          x: x + (w - measured) / 2,
          y: y + h * (i === 0 ? 0.47 : 0.72),
          size,
          width: measured,
          rtl: detectTextDirection(line) === 'rtl',
        });
      });
    }
  }

  for (const field of fields) {
    if (field.fieldType !== 'text' && field.fieldType !== 'select') continue;
    const text = shownFieldText(field);
    if (!text.trim()) continue;
    const [w, h] = uprightSize(field, field.width * width, field.height * height);
    const [x, y] = [-w / 2, -h / 2]; // from the middle of the box, before it is turned
    const turn = ((field.turn ?? 0) * Math.PI) / 180;
    const first = runs.length;
    const fit = fitFieldText(field, text, w, h, measureOnCanvas);
    const rtl = detectTextDirection(text) === 'rtl';
    fit.lines.forEach((line, i) => {
      const baseline = takesLines(field)
        ? y + FIELD_TOP + i * fit.fontSize * FIELD_LINE_HEIGHT + fit.fontSize * 0.8
        : y + h / 2 + fit.fontSize * 0.3;
      add(line, fieldFont(fit.fontSize), fit.fontSize, baseline, (m) => (rtl ? x + w - 4 - m : x + 4));
    });
    for (const run of runs.slice(first)) {
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      [run.x, run.y] = [
        (field.x + field.width / 2) * width + run.x * cos - run.y * sin,
        (field.y + field.height / 2) * height + run.x * sin + run.y * cos,
      ];
      run.turn = field.turn;
    }
  }
  return runs;
}

/** What the page made of the marks of one of its pages: pictures, and the words that lie under them. */
export interface Overlay {
  tiles: OverlayTile[];
  words: WordRun[];
}

/** The edits of one page as a picture, drawn with the page's canvas and fonts. */
export type DrawOverlay = typeof renderOverlay;

export const drawOverlayOnPage: DrawOverlay = async (...args) => {
  // Canvas text must use the real Arabic fonts, not a fallback, or the file would differ from the screen.
  await ensureArabicFontsLoaded();
  return renderOverlay(...args);
};

export interface ExportPdfOptions {
  mode?: 'editable' | 'flattened';
  /** With `flattened`: the marks become part of the page, the form stays one that can be filled in. */
  keepForm?: boolean;
  password?: string;
  /** Where the writer runs without a page of its own (`writerWorker.ts`). */
  drawOverlay?: DrawOverlay;
}

/**
 * Builds a PDF containing all annotations, form values, watermarks, page numbers and metadata.
 * - `flattened`: strips `/Widget` & `/AcroForm` and burns edits permanently into the page content
 *   (ideal for official submissions and printing).
 * - `editable`: keeps `/AcroForm` intact, tags each overlay stream with `/NamatOverlay true`,
 *   writes standard PDF `/Annots` for external readers, and embeds `namat-studio-edits.v1.json`
 *   so the file remains 100% editable when reopened on any device.
 */
export async function exportPdfBytes(
  originalBytes: Uint8Array,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumbers: PageNumberSettings,
  metadata: PdfDocumentMetadata,
  options: ExportPdfOptions = {}
): Promise<Uint8Array> {
  const mode = options.mode ?? 'flattened';
  const { PDFName, PDFArray, PDFBool, PDFStream, PDFRawStream, degrees } = await loadPdfLib();
  const drawOverlay = options.drawOverlay ?? drawOverlayOnPage;
  const pdfDoc = await openUnlocked(originalBytes, options.password);

  await writeDetails(pdfDoc, metadata);

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const hidden = await hiddenTextWriter(pdfDoc);

  // The answers go into the fields themselves, with appearances of their own, before anything else is drawn.
  const answers = formFields.length > 0 ? await writeFormAnswers(pdfDoc, formFields, drawOverlay) : undefined;

  // What a copy has no fields for stays on its pages, as it looks.
  const formStays = mode === 'editable' || options.keepForm === true;
  if (mode === 'flattened') await formIntoPages(pdfDoc, formStays ? 'signatures' : 'all');

  // Pages that came from another file of ours may have a drawing of that file: it belongs to the page here, and must
  // not go with the drawing of this save when the file is opened again.
  for (const page of pages) {
    const contents = page.node.Contents();
    for (const content of contents instanceof PDFArray ? contents.asArray() : [contents]) {
      const stream = pdfDoc.context.lookup(content);
      if (stream instanceof PDFStream) stream.dict.delete(PDFName.of(NAMAT_OVERLAY_KEY));
    }
  }

  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1;
    const page = pages[i];
    const box = viewBoxOf(page);
    const { width, height } = box;
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const isSideways = angle === 90 || angle === 270;
    const visualWidth = isSideways ? height : width;
    const visualHeight = isSideways ? width : height;

    const pageAnns = annotations.filter((a) => a.pageNumber === pageNumber);
    // A field with no box that could be written is drawn with the page, as before.
    const pageFields = formFields.filter((f) => f.pageNumber === pageNumber && !answers?.written.has(f.id));

    // A final copy has no fields any more: the words of what stood in them go with the page's.
    const stamped = !formStays
      ? (answers?.fields ?? []).filter((f) => f.pageNumber === pageNumber && answers?.written.has(f.id))
      : [];

    const overlay = await drawOverlay(
      visualWidth,
      visualHeight,
      pageAnns,
      pageFields,
      watermark,
      pageNumbers,
      pageNumber,
      totalPages,
      stamped
    );

    if (overlay && (overlay.tiles.length > 0 || stamped.length > 0)) {
      for (const tile of overlay.tiles) {
        // The tile was drawn as the page is shown: it is laid from its bottom left corner, turned as the page is.
        const [x, y] = visualToPdfPoint(
          tile.x / visualWidth,
          (tile.y + tile.height) / visualHeight,
          width,
          height,
          angle
        );
        page.drawImage(await pdfDoc.embedPng(tile.png), {
          x: box.x + x,
          y: box.y + y,
          width: tile.width,
          height: tile.height,
          rotate: degrees(angle),
        });
      }
      // Under the picture for the eye; in the same stream, so that it is taken off with it when opened here again.
      if (overlay.words.length > 0) hidden.write(page, overlay.words, box, angle);

      // In editable mode, tag the newly appended overlay content stream so reopening in Namat Studio
      // can strip it cleanly and recover the exact pristine base page without duplicating visuals.
      if (mode === 'editable') {
        const contents = page.node.Contents();
        const lastRef =
          contents instanceof PDFArray ? contents.get(contents.size() - 1) : contents ? contents : undefined;
        if (lastRef) {
          const streamObj = pdfDoc.context.lookup(lastRef);
          if (streamObj instanceof PDFStream || streamObj instanceof PDFRawStream) {
            streamObj.dict.set(PDFName.of(NAMAT_OVERLAY_KEY), PDFBool.True);
          }
        }
      }
    }
  }

  hidden.finish();

  if (mode === 'editable') {
    // Drawing on a page also puts its own content between these two, to go again when the file is opened here.
    const { context } = pdfDoc;
    for (const ref of [
      context.getPushGraphicsStateContentStream(),
      context.getPopGraphicsStateContentStream(),
    ]) {
      context.lookup(ref, PDFStream).dict.set(PDFName.of(NAMAT_OVERLAY_KEY), PDFBool.True);
    }
    const { attachEditableMetadataToPdf } = await loadEditablePdf();
    await attachEditableMetadataToPdf(
      pdfDoc,
      annotations,
      answers?.fields ?? formFields,
      watermark,
      pageNumbers,
      metadata,
      answers?.written
    );
    return await saveWithoutLeftovers(pdfDoc, { useObjectStreams: false });
  }

  return await saveWithoutLeftovers(pdfDoc);
}

/**
 * Export a permanently flattened PDF (no embedded edit metadata, AcroForm baked into the page).
 */
export async function exportFlattenedPdfBytes(
  originalBytes: Uint8Array,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumbers: PageNumberSettings,
  metadata: PdfDocumentMetadata,
  password?: string
): Promise<Uint8Array> {
  return exportPdfBytes(originalBytes, annotations, formFields, watermark, pageNumbers, metadata, {
    mode: 'flattened',
    password,
  });
}

/**
 * Save an editable PDF containing standard PDF `/Annots`, crisp visual overlay streams tagged for
 * clean restoration, and an embedded `namat-studio-edits.v1.json` payload.
 */
export async function exportEditablePdfBytes(
  originalBytes: Uint8Array,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumbers: PageNumberSettings,
  metadata: PdfDocumentMetadata,
  password?: string
): Promise<Uint8Array> {
  return exportPdfBytes(originalBytes, annotations, formFields, watermark, pageNumbers, metadata, {
    mode: 'editable',
    password,
  });
}

const bytesToAscii = (bytes: Uint8Array, start: number, end: number): string => {
  let out = '';
  for (let i = Math.max(0, start); i < Math.min(bytes.length, end); i++) out += String.fromCharCode(bytes[i]);
  return out;
};

/**
 * Last line of defence before a file is written (or the original overwritten): re-open the bytes we are
 * about to write and make sure they are a complete PDF with the page count we expect. Throws
 * `InvalidPdfOutputError` otherwise, so the caller can stop with the original file untouched.
 */
export async function verifyPdfOutput(
  bytes: Uint8Array,
  expectedPageCount?: number,
  password = ''
): Promise<void> {
  if (!bytes || bytes.length < 16) throw new InvalidPdfOutputError('The generated PDF is empty');
  if (!bytesToAscii(bytes, 0, 1024).includes('%PDF-')) {
    throw new InvalidPdfOutputError('The generated file does not start with a PDF header');
  }
  if (!bytesToAscii(bytes, bytes.length - 1024, bytes.length).includes('%%EOF')) {
    throw new InvalidPdfOutputError('The generated PDF is truncated (no end-of-file marker)');
  }
  const { PDFDocument } = await loadPdfLib();
  let pageCount: number;
  try {
    const reopened = await PDFDocument.load(bytes, { password, updateMetadata: false });
    pageCount = reopened.getPageCount();
  } catch (err) {
    throw new InvalidPdfOutputError(
      `The generated PDF cannot be re-opened: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (pageCount < 1) throw new InvalidPdfOutputError('The generated PDF has no pages');
  if (expectedPageCount !== undefined && pageCount !== expectedPageCount) {
    throw new InvalidPdfOutputError(
      `The generated PDF has ${pageCount} pages but ${expectedPageCount} were expected`
    );
  }
}

/**
 * Opens a PDF to work on. What it holds comes out unlocked, and it is saved without a lock. Many official files open
 * for everybody and only restrict what may be done with them: their content is locked too, with an empty password.
 * Fails when the file needs a password that was not given.
 */
export async function openUnlocked(pdfBytes: Uint8Array, password = '') {
  const { PDFDocument } = await loadPdfLib();
  return PDFDocument.load(pdfBytes, { password });
}

/**
 * Page Organization Operations
 */
export async function rotatePageBytes(
  pdfBytes: Uint8Array,
  pageNumber: number,
  deltaDegrees: 90 | -90 | 180,
  password?: string
): Promise<Uint8Array> {
  const { degrees } = await loadPdfLib();
  const doc = await openUnlocked(pdfBytes, password);
  const page = doc.getPage(pageNumber - 1);
  const currentRotation = page.getRotation().angle;
  const nextRotation = (currentRotation + deltaDegrees + 360) % 360;
  page.setRotation(degrees(nextRotation));
  return await saveWithoutLeftovers(doc);
}

export async function rotateAllPagesBytes(
  pdfBytes: Uint8Array,
  deltaDegrees: 90 | -90,
  password?: string
): Promise<Uint8Array> {
  const { degrees } = await loadPdfLib();
  const doc = await openUnlocked(pdfBytes, password);
  for (const page of doc.getPages()) {
    const currentRotation = page.getRotation().angle;
    page.setRotation(degrees((currentRotation + deltaDegrees + 360) % 360));
  }
  return await saveWithoutLeftovers(doc);
}

export async function deletePageBytes(
  pdfBytes: Uint8Array,
  pageNumber: number,
  password?: string
): Promise<Uint8Array> {
  const doc = await openUnlocked(pdfBytes, password);
  if (doc.getPageCount() <= 1) {
    throw new Error('لا يمكن حذف الصفحة الوحيدة في المستند / Cannot delete the only page in the document');
  }
  doc.removePage(pageNumber - 1);
  return await saveWithoutLeftovers(doc);
}

export async function duplicatePageBytes(
  pdfBytes: Uint8Array,
  pageNumber: number,
  password?: string
): Promise<Uint8Array> {
  const doc = await openUnlocked(pdfBytes, password);
  const [copiedPage] = await doc.copyPages(doc, [pageNumber - 1]);
  doc.insertPage(pageNumber, copiedPage);
  return await saveWithoutLeftovers(doc);
}

export async function movePageBytes(
  pdfBytes: Uint8Array,
  fromPageNumber: number,
  toPageNumber: number,
  password?: string
): Promise<Uint8Array> {
  const { PDFName } = await loadPdfLib();
  const doc = await openUnlocked(pdfBytes, password);
  const count = doc.getPageCount();
  if (
    fromPageNumber < 1 ||
    fromPageNumber > count ||
    toPageNumber < 1 ||
    toPageNumber > count ||
    fromPageNumber === toPageNumber
  ) {
    return pdfBytes;
  }

  // The page moves inside the document, so that its form, bookmarks and links stay as they are. What it takes over
  // from the group of pages it stands in has to go with it.
  const page = doc.getPage(fromPageNumber - 1);
  for (const name of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
    const inherited = page.node.getInheritableAttribute(PDFName.of(name));
    if (inherited) page.node.set(PDFName.of(name), inherited);
  }
  doc.removePage(fromPageNumber - 1);
  doc.context.assign(page.ref, page.node); // removing a page also deletes it
  doc.insertPage(toPageNumber - 1, page);
  return await saveWithoutLeftovers(doc);
}

export async function insertBlankPageBytes(
  pdfBytes: Uint8Array,
  afterPageNumber: number,
  password?: string
): Promise<Uint8Array> {
  const doc = await openUnlocked(pdfBytes, password);
  const refPage = doc.getPage(Math.max(0, Math.min(doc.getPageCount() - 1, afterPageNumber - 1)));
  const { width, height } = viewBoxOf(refPage); // as large as what is seen of it
  doc.insertPage(afterPageNumber, [width, height]);
  return await saveWithoutLeftovers(doc);
}

export interface MergedPdf {
  bytes: Uint8Array;
  /** What the added files hold as edits of this app, each with its pages as they are numbered now. */
  added: { annotations: PdfAnnotation[]; formFields: SavedFormFieldValue[]; changedSince: boolean }[];
  /** Marks of an added file stay as they are drawn: they can be seen but no longer changed. */
  someKeptAsSeen: boolean;
  /** Which of the added files were signed, by their place among them: what a signature shows stays on the page. */
  signed: number[];
}

/** A file that is to be added to another: our edits, and the document without their drawing. */
async function partsOf(
  bytes: Uint8Array,
  password = ''
): Promise<[ExtractedEditablePdf | null, PDFDocument]> {
  const { extractEditablePdfState } = await loadEditablePdf();
  let ours = await extractEditablePdfState(bytes, password);
  // A watermark and page numbers are for a whole document: here they stay on the pages that have them.
  if (ours?.envelope.watermark.enabled || ours?.envelope.pageNumbers.enabled) {
    ours = await extractEditablePdfState(bytes, password, true);
  }
  return [ours, await openUnlocked(ours?.basePdfBytes ?? bytes, password)];
}

export async function mergePdfFilesBytes(
  baseBytes: Uint8Array,
  additionalFilesBytes: Uint8Array[],
  password?: string,
  /** For each added file, what it asks for when it is opened. */
  passwords: (string | undefined)[] = []
): Promise<MergedPdf> {
  const mergedDoc = await openUnlocked(baseBytes, password);
  const added: MergedPdf['added'] = [];
  let someKeptAsSeen = false;
  const signed: number[] = [];
  for (const [nth, fileBytes] of additionalFilesBytes.entries()) {
    try {
      const before = mergedDoc.getPageCount();
      const [ours, otherDoc] = await partsOf(fileBytes, passwords[nth]);
      // A signature does not hold for the new file: what it shows stays on the page, as in a copy.
      if (await formIntoPages(otherDoc, 'signatures')) signed.push(nth);
      const { renamed } = carryPages(await loadPdfLib(), mergedDoc, otherDoc, otherDoc.getPageIndices(), {
        attachments: true,
      });
      if (!ours) continue;
      const here = <T extends { pageNumber: number }>(items: T[]): T[] =>
        items.map((item) => ({ ...item, pageNumber: item.pageNumber + before }));
      added.push({
        annotations: here(ours.envelope.annotations),
        formFields: here(ours.envelope.formFields).map((field) => ({
          ...field,
          fieldName: renamed.get(field.fieldName) ?? field.fieldName,
        })),
        changedSince: ours.changedSince,
      });
      if (ours.pagesChanged || ours.othersKept) someKeptAsSeen = true;
    } catch (error) {
      throw addedFileError(nth, error);
    }
  }
  return { bytes: await saveWithoutLeftovers(mergedDoc), added, someKeptAsSeen, signed };
}

export async function extractPagesBytes(
  pdfBytes: Uint8Array,
  pageNumbers: number[],
  password?: string
): Promise<Uint8Array> {
  const lib = await loadPdfLib();
  const srcDoc = await openUnlocked(pdfBytes, password);
  const newDoc = await lib.PDFDocument.create();
  const validIndices = pageNumbers.map((n) => n - 1).filter((idx) => idx >= 0 && idx < srcDoc.getPageCount());

  if (validIndices.length === 0) {
    throw new Error(
      'الرجاء اختيار صفحة واحدة على الأقل للاستخراج / Please select at least one page to extract'
    );
  }

  carryPages(lib, newDoc, srcDoc, validIndices, { attachments: false });
  // The pages are still those of that document: in its language, and from right to left if it is.
  const { PDFDict, PDFHexString, PDFName, PDFString } = lib;
  const language = srcDoc.catalog.lookup(PDFName.of('Lang'));
  if (language instanceof PDFString || language instanceof PDFHexString)
    newDoc.catalog.set(PDFName.of('Lang'), language.clone());
  const view = srcDoc.catalog.lookup(PDFName.of('ViewerPreferences'));
  if (view instanceof PDFDict && view.lookup(PDFName.of('Direction')) === PDFName.of('R2L'))
    newDoc.catalog.set(PDFName.of('ViewerPreferences'), newDoc.context.obj({ Direction: 'R2L' }));
  await writeDetails(newDoc, await readDetails(srcDoc));
  return await saveWithoutLeftovers(newDoc);
}

/**
 * Create a clean blank 1-page A4 PDF when the user wants to start a blank document from scratch
 */
export async function createBlankPdfDocumentBytes(): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([595.28, 841.89]);
  return await pdfDoc.save();
}

/** An owner's password that nobody knows, as the one of the opened file is not known either. */
const randomPassword = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => n.toString(16).padStart(2, '0')).join('');

/** What PDF.js calls each thing a locked file may allow (`getPermissions`). */
const ALLOWS = {
  print: 4,
  modify: 8,
  copy: 16,
  annotate: 32,
  fill: 256,
  access: 512,
  assemble: 1024,
  printWell: 2048,
};

/**
 * Locks a finished PDF behind a password (AES-256): it asks for the password to open. `allowed` is what the file that
 * was opened allowed, as PDF.js tells it; without it everything is allowed. Left unsaid, the library forbids it all.
 */
export async function protectPdfBytes(
  pdfBytes: Uint8Array,
  password: string,
  allowed?: number[] | null
): Promise<Uint8Array> {
  if (!password) throw new Error('A password is required / كلمة السر مطلوبة');
  const {
    PDFArray,
    PDFCatalog,
    PDFDict,
    PDFDocument,
    PDFHexString,
    PDFPageLeaf,
    PDFPageTree,
    PDFStream,
    PDFString,
  } = await loadPdfLib();
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });

  // pdf-lib locks only what it packs into streams. Text in the few objects that it writes as they are (the root of the
  // document, its pages) would stay readable for anybody, and come out garbled in every reader, which unlocks it. So
  // that text moves to objects of its own, and those are packed.
  const holdsText = (value: unknown): boolean =>
    value instanceof PDFString ||
    value instanceof PDFHexString ||
    (value instanceof PDFDict && value.values().some(holdsText)) ||
    (value instanceof PDFArray && value.asArray().some(holdsText));
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    const isWrittenAsItIs =
      object instanceof PDFStream ||
      object instanceof PDFCatalog ||
      object instanceof PDFPageTree ||
      object instanceof PDFPageLeaf ||
      ref.generationNumber !== 0;
    const dict = object instanceof PDFStream ? object.dict : object;
    if (!isWrittenAsItIs || !(dict instanceof PDFDict)) continue;
    for (const [key, value] of dict.entries()) {
      if (holdsText(value)) dict.set(key, doc.context.register(value));
    }
  }

  const may = (flag: number) => !allowed || allowed.includes(flag);
  const everything = Object.values(ALLOWS).every(may);
  doc.encrypt({
    userPassword: password,
    // With less than everything allowed, a reader must not take the one who opens it for the owner, who may all.
    ownerPassword: everything ? password : randomPassword(),
    permissions: {
      printing: may(ALLOWS.printWell) ? 'highResolution' : may(ALLOWS.print) ? 'lowResolution' : undefined,
      modifying: may(ALLOWS.modify),
      copying: may(ALLOWS.copy),
      annotating: may(ALLOWS.annotate),
      fillingForms: may(ALLOWS.fill),
      contentAccessibility: may(ALLOWS.access),
      documentAssembly: may(ALLOWS.assemble),
    },
  });
  return await doc.save();
}

/** Several pages at once, in one step: turned, doubled or taken out. */
export type PageEdit =
  { kind: 'rotate'; pages: number[]; delta: 90 | -90 } | { kind: 'duplicate' | 'remove'; pages: number[] };

export async function editPages(pdfBytes: Uint8Array, password: string | undefined, edit: PageEdit) {
  const { degrees } = await loadPdfLib();
  const doc = await openUnlocked(pdfBytes, password);
  // From the last page to the first, so that the numbers of the pages still to be done stay right.
  for (const n of [...edit.pages].sort((a, b) => b - a)) {
    if (edit.kind === 'rotate') {
      const page = doc.getPage(n - 1);
      page.setRotation(degrees((page.getRotation().angle + edit.delta + 360) % 360));
    } else if (edit.kind === 'remove') {
      doc.removePage(n - 1);
    } else {
      const [copy] = await doc.copyPages(doc, [n - 1]);
      doc.insertPage(n, copy);
    }
  }
  return saveWithoutLeftovers(doc);
}
