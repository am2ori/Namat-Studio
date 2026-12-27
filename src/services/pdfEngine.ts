import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/**
 * pdf-lib (~380 KB) is only needed once a document is edited or saved. It is loaded on first use, so
 * opening and viewing a file does not pay for it (see the bundle budget in `scripts/check-bundle-size.mjs`).
 */
const loadPdfLib = () => import('pdf-lib');
const loadEditablePdf = () => import('./editablePdf');

const saveWithoutLeftovers = async (doc: PDFDocument, options?: SaveOptions) =>
  (await loadEditablePdf()).saveWithoutLeftovers(doc, options);
import type { PDFObject } from 'pdf-lib';
import {
  PdfAnnotation,
  PdfFormField,
  WatermarkSettings,
  PageNumberSettings,
  PdfDocumentMetadata,
  NormalizedPoint,
  SearchMatch,
} from '../types/pdf';
import { ensureArabicFontsLoaded } from './fonts';
import { computeArrowGeometry, getArrowEndpoints } from './annotationGeometry';
import { detectTextDirection, wrapTextLines } from './textLayout';
import type { PDFDocument, SaveOptions } from 'pdf-lib';
import { NAMAT_OVERLAY_KEY } from './editsMarker';

// Configure PDF.js worker using Vite bundled asset URL
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export { pdfjsLib };

// Track active render tasks per canvas to cancel any in-flight render immediately and prevent glyph scrambling
const activeCanvasRenderTasks = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();

// Lightweight prioritized render queue so heavy slide decks never starve the main thread or PDF.js worker.
const MAX_CONCURRENT_PAGE_RENDERS = 2;
interface QueuedPageRender {
  canvas: HTMLCanvasElement;
  priority: number;
  signal?: AbortSignal;
  start: () => void;
  cancel: () => void;
}
let activePageRenderCount = 0;
const pageRenderQueue: QueuedPageRender[] = [];

function removeQueuedRenderForCanvas(canvas: HTMLCanvasElement): void {
  for (let i = pageRenderQueue.length - 1; i >= 0; i--) {
    if (pageRenderQueue[i].canvas === canvas) {
      const [removed] = pageRenderQueue.splice(i, 1);
      removed.cancel();
    }
  }
}

function drainPageRenderQueue(): void {
  while (activePageRenderCount < MAX_CONCURRENT_PAGE_RENDERS && pageRenderQueue.length > 0) {
    // Pick the lowest priority number (0 = visible page, 1 = adjacent, 2+ = buffer).
    let bestIdx = 0;
    for (let i = 1; i < pageRenderQueue.length; i++) {
      if (pageRenderQueue[i].priority < pageRenderQueue[bestIdx].priority) {
        bestIdx = i;
      }
    }
    const [next] = pageRenderQueue.splice(bestIdx, 1);
    if (next.signal?.aborted) {
      next.cancel();
      continue;
    }
    activePageRenderCount++;
    next.start();
  }
}

function acquireRenderSlot(
  canvas: HTMLCanvasElement,
  priority: number,
  signal?: AbortSignal
): Promise<boolean> {
  removeQueuedRenderForCanvas(canvas);
  if (signal?.aborted) return Promise.resolve(false);
  if (activePageRenderCount < MAX_CONCURRENT_PAGE_RENDERS) {
    activePageRenderCount++;
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (acquired: boolean) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(acquired);
    };
    const onAbort = () => {
      const idx = pageRenderQueue.indexOf(entry);
      if (idx !== -1) pageRenderQueue.splice(idx, 1);
      finish(false);
    };
    const entry: QueuedPageRender = {
      canvas,
      priority,
      signal,
      start: () => finish(true),
      cancel: () => finish(false),
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    pageRenderQueue.push(entry);
  });
}

function releaseRenderSlot(): void {
  activePageRenderCount = Math.max(0, activePageRenderCount - 1);
  drainPageRenderQueue();
}

/**
 * Load a PDF.js document from raw bytes with full local CMap, Standard Fonts, System Fonts, and XFA support.
 * IMPORTANT: In PDF.js, `useSystemFonts` and `disableFontFace` are mutually exclusive
 * (`loadSystemFont` asserts `!this.disableFontFace`), so `useSystemFonts` is set to `!disableFontFace`.
 */
export async function loadPdfJsDocument(
  pdfBytes: Uint8Array,
  disableFontFace = false,
  password?: string
): Promise<pdfjsLib.PDFDocumentProxy> {
  const copy = new Uint8Array(pdfBytes);
  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    password: password || undefined,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    useSystemFonts: !disableFontFace,
    enableXfa: true,
    isEvalSupported: false,
    disableFontFace,
    fontExtraProperties: true,
  });
  return await loadingTask.promise;
}

/**
 * Releases a PDF.js document: stops its render tasks and frees what the worker holds (the PDF bytes,
 * decoded fonts, images). Safe to call on an already destroyed document.
 */
export async function destroyPdfDocument(doc: pdfjsLib.PDFDocumentProxy): Promise<void> {
  try {
    await doc.destroy();
  } catch {
    // already destroyed or the worker is gone: nothing left to free
  }
}

/**
 * Clean & normalize form field string values (converts Arabic Presentation Forms \uFB50-\uFEFF
 * to standard Unicode Arabic letters while preserving diacritics and punctuation).
 */
export function cleanFormUnicodeString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) {
    return val.length > 0 ? String(val[0] ?? '').normalize('NFKC') : '';
  }
  return String(val).normalize('NFKC');
}

/**
 * Extract all interactive AcroForm / Widget form fields across all pages of the PDF document
 * so the user can click and fill them directly just like in Adobe Acrobat Reader / Pro.
 */
export async function extractAllFormFields(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  /** First page to read: after appending pages only the new ones need to be scanned. */
  startPage = 1
): Promise<PdfFormField[]> {
  const allFields: PdfFormField[] = [];

  for (let pageNumber = Math.max(1, startPage); pageNumber <= pdfDoc.numPages; pageNumber++) {
    try {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const rawAnnotations = await page.getAnnotations({ intent: 'display' });
      const pageFields: PdfFormField[] = [];

      for (const ann of rawAnnotations) {
        if (!ann || ann.subtype !== 'Widget') continue;
        if (ann.hidden || ann.pushButton || ann.isTooltipOnly) continue;
        if (!Array.isArray(ann.rect) || ann.rect.length < 4) continue;

        const vpRect = pdfjsLib.Util.normalizeRect(viewport.convertToViewportRectangle(ann.rect));
        const rawX = vpRect[0] / Math.max(1, viewport.width);
        const rawY = vpRect[1] / Math.max(1, viewport.height);
        const rawW = (vpRect[2] - vpRect[0]) / Math.max(1, viewport.width);
        const rawH = (vpRect[3] - vpRect[1]) / Math.max(1, viewport.height);

        const x = Math.max(0, Math.min(0.99, rawX));
        const y = Math.max(0, Math.min(0.99, rawY));
        const width = Math.max(0.012, Math.min(1 - x, rawW));
        const height = Math.max(0.012, Math.min(1 - y, rawH));

        const fieldName = String(ann.fieldName || ann.id || `field_${pageNumber}_${pageFields.length}`);
        const label = String(ann.alternativeText || ann.fieldName || '').trim() || undefined;
        const readOnly = Boolean(ann.readOnly);

        if (ann.fieldType === 'Tx') {
          const val = cleanFormUnicodeString(ann.fieldValue);
          const defVal = cleanFormUnicodeString(ann.defaultFieldValue);
          const alignment =
            ann.textAlignment === 1
              ? 'center'
              : ann.textAlignment === 2
                ? 'right'
                : ann.textAlignment === 0
                  ? 'left'
                  : undefined;
          const rawFontSize = ann.defaultAppearanceData?.fontSize;

          pageFields.push({
            id: String(ann.id || `${pageNumber}_${fieldName}_${pageFields.length}`),
            fieldName,
            label,
            pageNumber,
            fieldType: 'text',
            x,
            y,
            width,
            height,
            value: val,
            defaultValue: defVal,
            multiline: Boolean(ann.multiLine),
            readOnly,
            maxLen: typeof ann.maxLen === 'number' && ann.maxLen > 0 ? ann.maxLen : undefined,
            comb: Boolean(ann.comb),
            fontSize: typeof rawFontSize === 'number' && rawFontSize > 0 ? rawFontSize : undefined,
            textAlignment: alignment,
          });
        } else if (ann.fieldType === 'Btn') {
          if (ann.checkBox) {
            const exportVal = ann.exportValue ? String(ann.exportValue) : 'Yes';
            const rawVal = ann.fieldValue;
            const isChecked = Boolean(
              rawVal &&
              rawVal !== 'Off' &&
              rawVal !== false &&
              (ann.exportValue ? rawVal === ann.exportValue : true)
            );
            pageFields.push({
              id: String(ann.id || `${pageNumber}_${fieldName}_${pageFields.length}`),
              fieldName,
              label,
              pageNumber,
              fieldType: 'checkbox',
              x,
              y,
              width,
              height,
              value: isChecked,
              defaultValue: isChecked,
              exportValue: exportVal,
              readOnly,
            });
          } else if (ann.radioButton) {
            const btnVal = String(ann.buttonValue || ann.exportValue || ann.id || 'Choice');
            const rawVal = ann.fieldValue;
            const isChecked = Boolean(rawVal && rawVal !== 'Off' && rawVal === ann.buttonValue);
            pageFields.push({
              id: String(ann.id || `${pageNumber}_${fieldName}_${pageFields.length}`),
              fieldName,
              label,
              pageNumber,
              fieldType: 'radio',
              x,
              y,
              width,
              height,
              value: isChecked,
              defaultValue: isChecked,
              radioButtonValue: btnVal,
              readOnly,
            });
          }
        } else if (ann.fieldType === 'Ch') {
          const options = Array.isArray(ann.options)
            ? ann.options.map((o: { exportValue?: unknown; displayValue?: unknown } | null) => ({
                exportValue: cleanFormUnicodeString(o?.exportValue ?? o?.displayValue ?? ''),
                displayValue: cleanFormUnicodeString(o?.displayValue ?? o?.exportValue ?? ''),
              }))
            : [];
          const val = cleanFormUnicodeString(ann.fieldValue);
          pageFields.push({
            id: String(ann.id || `${pageNumber}_${fieldName}_${pageFields.length}`),
            fieldName,
            label,
            pageNumber,
            fieldType: 'select',
            x,
            y,
            width,
            height,
            value: val,
            defaultValue: val,
            options,
            readOnly,
          });
        }
      }

      // Sort fields on page from top-to-bottom, right-to-left (natural Arabic/form tab order)
      pageFields.sort((a, b) => {
        if (Math.abs(a.y - b.y) > 0.014) {
          return a.y - b.y;
        }
        return b.x - a.x;
      });

      allFields.push(...pageFields);
    } catch (err) {
      console.warn(`Could not extract form fields for page ${pageNumber}:`, err);
    }
  }

  return allFields;
}

/**
 * Normalize Arabic & Unicode text (converts Arabic Presentation Forms \uFB50-\uFEFF to standard letters
 * and strips diacritics/tatweel) so searching and copying Arabic text works reliably.
 */
export function normalizeArabicText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip harakat & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function yieldToIdle(): Promise<void> {
  return new Promise((resolve) => {
    const ric = (
      globalThis as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof ric === 'function') {
      ric(() => resolve(), { timeout: 120 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Extract readable text from all pages for instant full-text search & copy.
 * Yields between batches using `requestIdleCallback` so large documents stay responsive.
 */
export async function extractAllPagesText(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  options: {
    /** Polled between pages; return true to stop (document closed or replaced). */
    shouldCancel?: () => boolean;
    /** Called every `progressEvery` pages with the text collected so far. */
    onProgress?: (partial: Map<number, string>) => void;
    progressEvery?: number;
  } = {}
): Promise<Map<number, string>> {
  const { shouldCancel, onProgress, progressEvery = 10 } = options;
  const map = new Map<number, string>();
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    if (shouldCancel?.()) return map;
    try {
      const page = await pdfDoc.getPage(i);
      const textContent = await page.getTextContent();
      const parts: string[] = [];
      let lastY: number | null = null;

      for (const item of textContent.items) {
        if (!item || !('str' in item) || typeof item.str !== 'string') continue;
        const y = item.transform ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          parts.push('\n');
        } else if (parts.length > 0 && !parts[parts.length - 1].endsWith('\n')) {
          parts.push(' ');
        }
        parts.push(item.str.normalize('NFKC'));
        if (y !== null) lastY = y;
      }

      map.set(
        i,
        parts
          .join('')
          .replace(/[ \t]+/g, ' ')
          .trim()
      );
    } catch {
      map.set(i, '');
    }
    if (i % progressEvery === 0 && i < pdfDoc.numPages) {
      onProgress?.(map);
      await yieldToIdle();
    }
  }
  return map;
}

/**
 * Maps every character of the normalised page text (`normalizeArabicText(raw).toLowerCase()`) back to its index in
 * the raw text, so a match found in the normalised text can be cut out of, and highlighted in, the text as it is
 * written in the PDF (with its diacritics and letter variants). Returns null when the two cannot be paired
 * reliably (a character that normalises together with its neighbours); callers then fall back to plain indexes.
 */
function normalizedToRawIndex(raw: string, normalized: string): number[] | null {
  const map: number[] = [];
  let built = '';
  let rawIndex = 0;
  for (const ch of raw) {
    const n = normalizeArabicText(ch);
    for (let k = 0; k < n.length; k++) map.push(rawIndex);
    built += n;
    rawIndex += ch.length;
  }
  return built.length === normalized.length && built.toLowerCase() === normalized ? map : null;
}

/** Words of context kept around a match in the result list (in characters, before and after). */
const SNIPPET_BEFORE = 25;
const SNIPPET_AFTER = 35;
const SNIPPET_MARK = '...';

/**
 * Finds EVERY occurrence of `query` across all pages (Arabic-normalised, case-insensitive; also tries
 * the reversed query because some PDFs store Arabic in visual order). Each hit carries a snippet of the page
 * text around it and where the hit sits inside that snippet. Pure: used by search and unit tests.
 */
export function findSearchMatches(query: string, pagesText: Map<number, string>): SearchMatch[] {
  if (!query.trim()) return [];
  const results: SearchMatch[] = [];
  const normQuery = normalizeArabicText(query.trim()).toLowerCase();
  const reversedQuery = normQuery.split('').reverse().join('');
  if (!normQuery) return [];

  const sortedPages = Array.from(pagesText.keys()).sort((a, b) => a - b);
  for (const pageNumber of sortedPages) {
    const rawText = pagesText.get(pageNumber) ?? '';
    const normPageText = normalizeArabicText(rawText).toLowerCase();
    let toRaw: number[] | null | undefined; // built on the first hit of the page only
    const rawIndexOf = (normIndex: number): number => {
      if (toRaw === undefined) toRaw = normalizedToRawIndex(rawText, normPageText);
      if (!toRaw) return Math.min(normIndex, rawText.length);
      return normIndex < toRaw.length ? toRaw[normIndex] : rawText.length;
    };

    let occ = 0;
    const collect = (needle: string) => {
      let from = 0;
      while (from <= normPageText.length - needle.length) {
        const idx = normPageText.indexOf(needle, from);
        if (idx === -1) break;
        const rawStart = rawIndexOf(idx);
        const rawEnd = Math.min(rawText.length, Math.max(rawStart + 1, rawIndexOf(idx + needle.length)));
        const snippetStart = Math.max(0, rawStart - SNIPPET_BEFORE);
        const snippetEnd = Math.min(rawText.length, rawEnd + SNIPPET_AFTER);
        results.push({
          pageNumber,
          snippet: SNIPPET_MARK + rawText.slice(snippetStart, snippetEnd) + SNIPPET_MARK,
          occurrenceIndexInPage: occ++,
          snippetHighlight: toRaw
            ? {
                start: SNIPPET_MARK.length + rawStart - snippetStart,
                end: SNIPPET_MARK.length + rawEnd - snippetStart,
              }
            : undefined,
        });
        from = idx + Math.max(1, needle.length);
      }
    };

    collect(normQuery);
    if (occ === 0 && reversedQuery.length > 1 && reversedQuery !== normQuery) collect(reversedQuery);
  }
  return results;
}

/**
 * Render a specific PDF page to an HTMLCanvasElement using an atomic offscreen buffer
 * and cancelling any previous in-flight RenderTask so concurrent renders NEVER collide or scramble glyphs.
 * Uses `AnnotationMode.ENABLE_FORMS` so editable form fields are rendered by our interactive HTML layer
 * instead of rasterizing broken static widget appearances onto the canvas.
 */
export async function renderPageToCanvas(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetCanvas: HTMLCanvasElement,
  scale: number,
  signal?: AbortSignal,
  priority = 10
): Promise<{ width: number; height: number }> {
  // 1. Cancel any previous render task running or queued for this targetCanvas
  removeQueuedRenderForCanvas(targetCanvas);
  const existingTask = activeCanvasRenderTasks.get(targetCanvas);
  if (existingTask) {
    try {
      existingTask.cancel();
    } catch {
      // ignore cancel errors
    }
    activeCanvasRenderTasks.delete(targetCanvas);
  }

  const slotAcquired = await acquireRenderSlot(targetCanvas, priority, signal);
  if (!slotAcquired) {
    const page = await pdfDoc.getPage(pageNumber);
    const vp = page.getViewport({ scale });
    return { width: Math.max(1, Math.floor(vp.width)), height: Math.max(1, Math.floor(vp.height)) };
  }

  try {
    const page = await pdfDoc.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pixelWidth = Math.max(1, Math.floor(viewport.width * dpr));
    const pixelHeight = Math.max(1, Math.floor(viewport.height * dpr));
    const cssWidth = Math.max(1, Math.floor(viewport.width));
    const cssHeight = Math.max(1, Math.floor(viewport.height));

    // The caller may have scrolled away (or unmounted) while the page was loading.
    if (signal?.aborted) return { width: cssWidth, height: cssHeight };

    // 2. Render to a completely isolated offscreen canvas first
    const offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = pixelWidth;
    offscreenCanvas.height = pixelHeight;
    const offCtx = offscreenCanvas.getContext('2d', { alpha: false });
    if (!offCtx) throw new Error('Offscreen 2D context unavailable');

    offCtx.fillStyle = '#ffffff';
    offCtx.fillRect(0, 0, pixelWidth, pixelHeight);
    offCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const renderTask = page.render({
      canvasContext: offCtx,
      viewport,
      annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS,
    });

    activeCanvasRenderTasks.set(targetCanvas, renderTask);

    try {
      await renderTask.promise;
    } catch (err: unknown) {
      if ((err as { name?: string } | null)?.name === 'RenderingCancelledException') {
        return { width: cssWidth, height: cssHeight };
      }
      throw err;
    } finally {
      if (activeCanvasRenderTasks.get(targetCanvas) === renderTask) {
        activeCanvasRenderTasks.delete(targetCanvas);
      }
    }

    // 3. Atomically copy the finished crisp render onto the visible targetCanvas
    // (unless the caller gave up in the meantime: that would resurrect a freed canvas).
    if (signal?.aborted) return { width: cssWidth, height: cssHeight };
    targetCanvas.width = pixelWidth;
    targetCanvas.height = pixelHeight;
    targetCanvas.style.width = `${cssWidth}px`;
    targetCanvas.style.height = `${cssHeight}px`;

    const targetCtx = targetCanvas.getContext('2d');
    if (targetCtx) {
      targetCtx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.clearRect(0, 0, pixelWidth, pixelHeight);
      targetCtx.drawImage(offscreenCanvas, 0, 0);
    }

    return { width: cssWidth, height: cssHeight };
  } finally {
    releaseRenderSlot();
  }
}

/**
 * Frees the pixel memory of a page canvas that has left the viewport (windowed rendering).
 * Cancels any in-flight or queued render for it and shrinks the backing store to 0x0; the page frame
 * keeps its CSS size, so the scroll height does not change. A later call to
 * `renderPageToCanvas` brings the canvas back.
 */
export function releasePageCanvas(canvas: HTMLCanvasElement): void {
  removeQueuedRenderForCanvas(canvas);
  const task = activeCanvasRenderTasks.get(canvas);
  if (task) {
    try {
      task.cancel();
    } catch {
      // ignore cancel errors
    }
    activeCanvasRenderTasks.delete(canvas);
  }
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Render a thumbnail DataURL for a page
 */
export async function renderPageThumbnail(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetWidth = 220
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const unscaledViewport = page.getViewport({ scale: 1 });
  const scale = targetWidth / Math.max(1, unscaledViewport.width);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS,
  }).promise;

  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Rotate normalized annotation coordinates when a page is rotated 90° clockwise or counter-clockwise
 */
export function rotateAnnotationsForPage(
  annotations: PdfAnnotation[],
  pageNumber: number,
  deltaDegrees: 90 | -90
): PdfAnnotation[] {
  const rotatePoint = (pt: NormalizedPoint): NormalizedPoint => {
    if (deltaDegrees === 90) {
      return { x: 1 - pt.y, y: pt.x };
    } else {
      return { x: pt.y, y: 1 - pt.x };
    }
  };

  return annotations.map((ann) => {
    if (ann.pageNumber !== pageNumber) return ann;

    let newX = ann.x;
    let newY = ann.y;
    const newW = ann.height;
    const newH = ann.width;

    if (deltaDegrees === 90) {
      newX = Math.max(0, Math.min(1 - newW, 1 - ann.y - ann.height));
      newY = Math.max(0, Math.min(1 - newH, ann.x));
    } else {
      newX = Math.max(0, Math.min(1 - newW, ann.y));
      newY = Math.max(0, Math.min(1 - newH, 1 - ann.x - ann.width));
    }

    // An arrow saved by an older version has no points: give it its two ends first,
    // otherwise rotating its box would turn it into a short horizontal stub.
    let sourcePoints = ann.points;
    if (ann.type === 'arrow' && (!sourcePoints || sourcePoints.length < 2)) {
      const { start, end } = getArrowEndpoints(ann);
      sourcePoints = [start, end];
    }
    const rotatedPoints = sourcePoints ? sourcePoints.map(rotatePoint) : undefined;

    return {
      ...ann,
      x: newX,
      y: newY,
      width: newW,
      height: newH,
      points: rotatedPoints,
    };
  });
}

/**
 * Rotate normalized form field coordinates when a page is rotated 90° clockwise or counter-clockwise
 */
export function rotateFormFieldsForPage(
  fields: PdfFormField[],
  pageNumber: number,
  deltaDegrees: 90 | -90
): PdfFormField[] {
  return fields.map((field) => {
    if (field.pageNumber !== pageNumber) return field;
    const newW = field.height;
    const newH = field.width;
    const newX =
      deltaDegrees === 90
        ? Math.max(0, Math.min(1 - newW, 1 - field.y - field.height))
        : Math.max(0, Math.min(1 - newW, field.y));
    const newY =
      deltaDegrees === 90
        ? Math.max(0, Math.min(1 - newH, field.x))
        : Math.max(0, Math.min(1 - newH, 1 - field.x - field.width));

    return {
      ...field,
      x: newX,
      y: newY,
      width: newW,
      height: newH,
    };
  });
}

/**
 * Remap annotation page numbers when a page is moved from `fromPage` to `toPage`
 */
export function remapAnnotationsOnPageMove<T extends { pageNumber: number }>(
  items: T[],
  fromPage: number,
  toPage: number
): T[] {
  if (fromPage === toPage) return items;
  return items.map((item) => {
    const p = item.pageNumber;
    if (p === fromPage) {
      return { ...item, pageNumber: toPage };
    }
    if (fromPage < toPage && p > fromPage && p <= toPage) {
      return { ...item, pageNumber: p - 1 };
    }
    if (fromPage > toPage && p >= toPage && p < fromPage) {
      return { ...item, pageNumber: p + 1 };
    }
    return item;
  });
}

/**
 * Remap annotations when a page is duplicated (copies annotations onto the duplicated page too!)
 */
export function remapAnnotationsOnPageDuplicate<T extends { id: string; pageNumber: number }>(
  items: T[],
  duplicatedPageNumber: number
): T[] {
  const shifted = items.map((item) =>
    item.pageNumber > duplicatedPageNumber ? { ...item, pageNumber: item.pageNumber + 1 } : item
  );
  const cloned = items
    .filter((item) => item.pageNumber === duplicatedPageNumber)
    .map((item, idx) => ({
      ...item,
      id: `${item.id}_dup_${Date.now()}_${idx}`,
      pageNumber: duplicatedPageNumber + 1,
    }));
  return [...shifted, ...cloned];
}

/**
 * Remap annotations when a blank page is inserted after `afterPageNumber`
 */
/**
 * Annotations / form fields for a document made of `pageNumbers` of this one (see `extractPagesBytes`):
 * those on other pages are dropped and the rest are renumbered to their position in the new document.
 * A page listed twice gives its items twice (the copies get a `_n` suffix on their id).
 */
export function remapAnnotationsOnPagesExtract<T extends { id: string; pageNumber: number }>(
  items: T[],
  pageNumbers: number[]
): T[] {
  const out: T[] = [];
  pageNumbers.forEach((original, index) => {
    const nth = pageNumbers.slice(0, index).filter((n) => n === original).length;
    for (const item of items) {
      if (item.pageNumber !== original) continue;
      out.push({ ...item, id: nth === 0 ? item.id : `${item.id}_${nth}`, pageNumber: index + 1 });
    }
  });
  return out;
}

export function remapAnnotationsOnPageInsert<T extends { pageNumber: number }>(
  items: T[],
  afterPageNumber: number
): T[] {
  return items.map((item) =>
    item.pageNumber > afterPageNumber ? { ...item, pageNumber: item.pageNumber + 1 } : item
  );
}

/**
 * Generate a high-resolution Stamp image DataURL supporting Arabic & English
 */
export function generateStampDataUrl(options: {
  titleAr: string;
  subtitleText: string;
  color: string;
  bgColor: string;
  borderColor: string;
  includeDate?: boolean;
  /** Locale used to format the stamp date (defaults to 'ar-SA') */
  locale?: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 220;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const pad = 16;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;
  const r = 22;

  ctx.save();
  ctx.fillStyle = options.bgColor;
  ctx.strokeStyle = options.borderColor;
  ctx.lineWidth = 8;

  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, r);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 3;
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.roundRect(pad + 12, pad + 12, w - 24, h - 24, r - 6);
  ctx.stroke();
  ctx.setLineDash([]);

  // Keep RTL by default; use LTR only when an explicit non-Arabic locale is requested
  ctx.direction = options.locale && !options.locale.startsWith('ar') ? 'ltr' : 'rtl';
  ctx.fillStyle = options.color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 44px "Tajawal", "Cairo", sans-serif';
  ctx.fillText(options.titleAr, canvas.width / 2, options.includeDate ? 86 : 100);

  const dateStr = new Date().toLocaleDateString(options.locale || 'ar-SA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sub = options.includeDate ? `${options.subtitleText} • ${dateStr}` : options.subtitleText;

  ctx.font = '700 22px "Tajawal", "Cairo", sans-serif';
  ctx.fillText(sub, canvas.width / 2, 148);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Helper to wrap multiline text to fit inside a given width on a 2D canvas
 */
function wrapCanvasTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  return wrapTextLines(text, maxWidth, (line) => ctx.measureText(line).width);
}

/**
 * Draws text wrapped inside a box, like the text boxes and notes on screen: lines break at the
 * box width, the block runs right-to-left or left-to-right by its first letter, and whatever does
 * not fit is cut off at the box edge (the screen clips it the same way).
 * The caller sets font, colour and baseline.
 */
function drawWrappedTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  padding: number,
  fontSize: number,
  lineHeightFactor = 1.375
): void {
  const direction = detectTextDirection(text);
  const isRtl = direction === 'rtl';
  ctx.direction = direction;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';

  const lines = wrapCanvasTextLines(ctx, text, Math.max(10, box.w - padding * 2));
  const textX = isRtl ? box.x + box.w - padding : box.x + padding;

  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  lines.forEach((line, idx) => {
    ctx.fillText(line, textX, box.y + padding + idx * fontSize * lineHeightFactor);
  });
  ctx.restore();
}

/**
 * Render an entire page's interactive form fields + custom annotations + watermark + page numbers
 * onto an offscreen high-DPI transparent PNG taking into account the visual rotation of the PDF page
 * so exported and printed PDFs match the screen 100% with full Arabic shaping!
 */
async function renderAnnotationsOverlayToPng(
  visualWidthPt: number,
  visualHeightPt: number,
  annotations: PdfAnnotation[],
  formFields: PdfFormField[],
  watermark: WatermarkSettings,
  pageNumberConfig: PageNumberSettings,
  currentPage: number,
  totalPages: number
): Promise<Uint8Array | null> {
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

  if (!hasAnnotations && !hasFormValues && !hasWatermark && !hasPageNumber) {
    return null;
  }

  const scale = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(visualWidthPt * scale);
  canvas.height = Math.ceil(visualHeightPt * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // 1. Draw Watermark if enabled
  if (hasWatermark) {
    ctx.save();
    ctx.globalAlpha = watermark.opacity;
    ctx.fillStyle = watermark.color;
    ctx.direction = /[\u0600-\u06FF]/.test(watermark.text) ? 'rtl' : 'ltr';
    ctx.font = `800 ${watermark.fontSize}px "Tajawal", "Cairo", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(visualWidthPt / 2, visualHeightPt / 2);
    if (watermark.diagonal) {
      ctx.rotate((-35 * Math.PI) / 180);
    }
    ctx.fillText(watermark.text, 0, 0);
    ctx.restore();
  }

  // 2. Draw all filled Interactive Form Fields (AcroForm values)
  for (const field of activeFormFields) {
    const fx = field.x * visualWidthPt;
    const fy = field.y * visualHeightPt;
    const fw = field.width * visualWidthPt;
    const fh = field.height * visualHeightPt;

    ctx.save();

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
      let textVal = String(field.value ?? '');
      if (field.fieldType === 'select' && field.options && field.options.length > 0) {
        const found = field.options.find((o) => o.exportValue === textVal || o.displayValue === textVal);
        if (found) textVal = found.displayValue;
      }

      if (textVal.trim().length > 0) {
        ctx.beginPath();
        ctx.rect(fx, fy, fw, fh);
        ctx.clip();

        const isRtl = /[\u0600-\u06FF]/.test(textVal);
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.fillStyle = '#0f172a';

        const computedFontSize =
          field.fontSize && field.fontSize > 0
            ? Math.min(field.fontSize, fh * 0.78)
            : field.multiline
              ? 12
              : Math.max(8.5, Math.min(15, fh * 0.6));

        ctx.font = `700 ${computedFontSize}px "Tajawal", "Cairo", "Arial", sans-serif`;

        if (field.comb && field.maxLen && field.maxLen > 0 && !field.multiline) {
          const cellW = fw / field.maxLen;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const chars = Array.from(textVal).slice(0, field.maxLen);
          chars.forEach((ch, idx) => {
            const cellIndex = isRtl ? field.maxLen! - 1 - idx : idx;
            ctx.fillText(ch, fx + cellIndex * cellW + cellW / 2, fy + fh / 2);
          });
        } else if (!field.multiline) {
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
          const wrappedLines = wrapCanvasTextLines(ctx, textVal, Math.max(20, fw - 8));
          const lineHeight = computedFontSize * 1.32;
          wrappedLines.forEach((line, idx) => {
            ctx.fillText(line, textX, fy + 3 + idx * lineHeight);
          });
        }
      }
    }

    ctx.restore();
  }

  // 3. Draw all custom page annotations in order
  for (const ann of annotations) {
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
      ctx.strokeStyle = ann.color || '#2563eb';
      ctx.lineWidth = ann.strokeWidth || 3;
      ctx.strokeRect(x, y, w, h);
    } else if (ann.type === 'circle') {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
        ctx.fillStyle = ann.backgroundColor;
        ctx.fill();
      }
      ctx.strokeStyle = ann.color || '#2563eb';
      ctx.lineWidth = ann.strokeWidth || 3;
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
      if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
        ctx.fillStyle = ann.backgroundColor;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 6);
        ctx.fill();
      }
      ctx.fillStyle = ann.color || '#0f172a';
      const fontSize = ann.fontSize || 18;
      ctx.font = `700 ${fontSize}px "Tajawal", "Cairo", sans-serif`;
      drawWrappedTextBlock(ctx, ann.text || '', { x, y, w, h }, 4, fontSize);
    } else if (ann.type === 'note') {
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.roundRect(x, y, w, 24, [8, 8, 0, 0]);
      ctx.fill();

      ctx.direction = 'rtl';
      ctx.fillStyle = '#854d0e';
      ctx.font = `700 11px "Tajawal", sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.noteTitle || 'ملاحظة', x + w - 8, y + 12);

      ctx.fillStyle = '#1e293b';
      const fontSize = ann.fontSize || 13;
      ctx.font = `700 ${fontSize}px "Tajawal", sans-serif`;
      drawWrappedTextBlock(ctx, ann.text || '', { x, y: y + 24, w, h: Math.max(0, h - 24) }, 6, fontSize);
    } else if (
      (ann.type === 'signature' || ann.type === 'stamp' || ann.type === 'image') &&
      ann.imageDataUrl
    ) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, x, y, w, h);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = ann.imageDataUrl!;
      });
    }

    ctx.restore();
  }

  // 4. Draw Page Number if enabled
  if (hasPageNumber) {
    ctx.save();
    ctx.fillStyle = '#475569';
    ctx.direction = pageNumberConfig.format === 'arabic' ? 'rtl' : 'ltr';
    ctx.font = '700 12px "Tajawal", "Cairo", sans-serif';
    const label =
      pageNumberConfig.format === 'arabic'
        ? `صفحة ${currentPage} من ${totalPages}`
        : `${currentPage} / ${totalPages}`;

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

  const dataUrl = canvas.toDataURL('image/png');
  return dataUrlToUint8Array(dataUrl);
}

export interface ExportPdfOptions {
  mode?: 'editable' | 'flattened';
  password?: string;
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
  const { PDFName, PDFDict, PDFArray, PDFBool, PDFStream, PDFRawStream, degrees } = await loadPdfLib();
  // Canvas text must use the real Arabic fonts, not a fallback, or the file would differ from the screen.
  await ensureArabicFontsLoaded();
  const pdfDoc = await openUnlocked(originalBytes, options.password);

  if (metadata.title) pdfDoc.setTitle(metadata.title);
  if (metadata.author) pdfDoc.setAuthor(metadata.author);
  if (metadata.subject) pdfDoc.setSubject(metadata.subject);
  if (metadata.keywords) {
    pdfDoc.setKeywords(
      metadata.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    );
  }
  pdfDoc.setProducer('Namat Studio');
  pdfDoc.setCreator('Namat Studio');

  const pages = pdfDoc.getPages();
  const totalPages = pages.length;

  // In flattened mode, strip `/Widget` annotations and `/AcroForm` so old/garbled widget appearance
  // streams never conflict with the crisp Arabic/English rendered form values.
  if (mode === 'flattened' && formFields.length > 0) {
    for (const page of pages) {
      try {
        const annotsRef = page.node.get(PDFName.of('Annots'));
        const annotsArray = pdfDoc.context.lookupMaybe(annotsRef, PDFArray);
        if (annotsArray) {
          const kept: PDFObject[] = [];
          for (let idx = 0; idx < annotsArray.size(); idx++) {
            const itemRef = annotsArray.get(idx);
            const dict = pdfDoc.context.lookupMaybe(itemRef, PDFDict);
            const subtype = dict?.get(PDFName.of('Subtype'));
            if (subtype && subtype.toString() === '/Widget') {
              continue;
            }
            kept.push(itemRef);
          }
          if (kept.length === 0) {
            page.node.delete(PDFName.of('Annots'));
          } else {
            page.node.set(PDFName.of('Annots'), pdfDoc.context.obj(kept));
          }
        }
      } catch {
        // Ignore non-standard Annots
      }
    }
    try {
      pdfDoc.catalog.delete(PDFName.of('AcroForm'));
    } catch {
      // Ignore
    }
  }

  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1;
    const page = pages[i];
    const { width, height } = page.getSize();
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    const isSideways = angle === 90 || angle === 270;
    const visualWidth = isSideways ? height : width;
    const visualHeight = isSideways ? width : height;

    const pageAnns = annotations.filter((a) => a.pageNumber === pageNumber);
    const pageFields = formFields.filter((f) => f.pageNumber === pageNumber);

    const overlayPngBytes = await renderAnnotationsOverlayToPng(
      visualWidth,
      visualHeight,
      pageAnns,
      pageFields,
      watermark,
      pageNumbers,
      pageNumber,
      totalPages
    );

    if (overlayPngBytes) {
      const embeddedImage = await pdfDoc.embedPng(overlayPngBytes);
      if (angle === 0) {
        page.drawImage(embeddedImage, {
          x: 0,
          y: 0,
          width,
          height,
        });
      } else if (angle === 90) {
        // The page is shown turned 90° clockwise, so the picture (made in the shown orientation) is
        // turned 90° counter-clockwise about the page's bottom-right corner to sit on it upright.
        page.drawImage(embeddedImage, {
          x: width,
          y: 0,
          width: visualWidth,
          height: visualHeight,
          rotate: degrees(90),
        });
      } else if (angle === 180) {
        page.drawImage(embeddedImage, {
          x: width,
          y: height,
          width,
          height,
          rotate: degrees(180),
        });
      } else if (angle === 270) {
        // Shown turned 270° clockwise (90° counter-clockwise): turn the picture 90° clockwise about
        // the page's top-left corner.
        page.drawImage(embeddedImage, {
          x: 0,
          y: height,
          width: visualWidth,
          height: visualHeight,
          rotate: degrees(-90),
        });
      }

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
    await attachEditableMetadataToPdf(pdfDoc, annotations, formFields, watermark, pageNumbers, metadata);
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

/** Thrown when a freshly built PDF fails the pre-write sanity check: nothing has been written yet. */
export class InvalidPdfOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPdfOutputError';
  }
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
async function openUnlocked(pdfBytes: Uint8Array, password = '') {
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
  const { width, height } = refPage.getSize();
  doc.insertPage(afterPageNumber, [width, height]);
  return await saveWithoutLeftovers(doc);
}

export async function mergePdfFilesBytes(
  baseBytes: Uint8Array,
  additionalFilesBytes: Uint8Array[],
  password?: string
): Promise<Uint8Array> {
  const mergedDoc = await openUnlocked(baseBytes, password);
  for (const fileBytes of additionalFilesBytes) {
    const otherDoc = await openUnlocked(fileBytes);
    const indices = otherDoc.getPageIndices();
    const copied = await mergedDoc.copyPages(otherDoc, indices);
    copied.forEach((p) => mergedDoc.addPage(p));
  }
  return await saveWithoutLeftovers(mergedDoc);
}

export async function extractPagesBytes(
  pdfBytes: Uint8Array,
  pageNumbers: number[],
  password?: string
): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const srcDoc = await openUnlocked(pdfBytes, password);
  const newDoc = await PDFDocument.create();
  const validIndices = pageNumbers.map((n) => n - 1).filter((idx) => idx >= 0 && idx < srcDoc.getPageCount());

  if (validIndices.length === 0) {
    throw new Error(
      'الرجاء اختيار صفحة واحدة على الأقل للاستخراج / Please select at least one page to extract'
    );
  }

  // The other pages go first. A link to one of them would bring its content along, hidden in the new file.
  const kept = [...new Set(validIndices)].sort((a, b) => a - b);
  for (let i = srcDoc.getPageCount() - 1; i >= 0; i--) if (!kept.includes(i)) srcDoc.removePage(i);
  const copied = await newDoc.copyPages(
    srcDoc,
    validIndices.map((index) => kept.indexOf(index))
  );
  copied.forEach((p) => newDoc.addPage(p));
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

/**
 * Create a sample interactive PDF form with real AcroForm fields (Text fields, Checkboxes, Dropdown)
 * so the user can test interactive form filling and signing just like in Adobe Acrobat Reader.
 */
export async function createSamplePdfBytes(): Promise<Uint8Array> {
  const { PDFDocument } = await loadPdfLib();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('نموذج تفاعلي تجريبي - ستوديو نمط');
  pdfDoc.setAuthor('Namat Studio');

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(pageWidth * scale);
  canvas.height = Math.floor(pageHeight * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.direction = 'rtl';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pageWidth, pageHeight);

  const grad = ctx.createLinearGradient(0, 0, pageWidth, 0);
  grad.addColorStop(0, '#1e3a8a');
  grad.addColorStop(1, '#2563eb');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, pageWidth, 95);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px "Tajawal", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('نموذج استمارة تفاعلية قابلة للتعبئة المباشرة (AcroForm)', pageWidth - 36, 48);
  ctx.font = '600 12px "Tajawal", sans-serif';
  ctx.fillText(
    'اضغط داخل أي حقل أزرق للكتابة المباشرة أو اختيار الإجابة تماماً مثل أدوبي أكروبات',
    pageWidth - 36,
    74
  );

  // Draw form labels on background
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 14px "Tajawal", sans-serif';
  ctx.fillText('الاسم الكامل:', pageWidth - 36, 152);
  ctx.fillText('رقم الهوية / السجل:', pageWidth - 36, 202);
  ctx.fillText('رقم الجوال:', pageWidth - 36, 252);
  ctx.fillText('القسم / الإدارة:', pageWidth - 36, 302);
  ctx.fillText('ملاحظات وتفاصيل الطلب:', pageWidth - 36, 360);
  ctx.fillText('أقر بصحة البيانات المدخلة أعلاه:', pageWidth - 68, 476);

  const pngBytes = dataUrlToUint8Array(canvas.toDataURL('image/png'));
  const embeddedPng = await pdfDoc.embedPng(pngBytes);
  const page = pdfDoc.addPage([pageWidth, pageHeight]);
  page.drawImage(embeddedPng, { x: 0, y: 0, width: pageWidth, height: pageHeight });

  // Add real interactive AcroForm fields using pdf-lib
  const form = pdfDoc.getForm();

  const fullNameField = form.createTextField('FullName');
  fullNameField.addToPage(page, { x: 60, y: pageHeight - 165, width: 370, height: 28 });

  const idField = form.createTextField('NationalID');
  idField.addToPage(page, { x: 230, y: pageHeight - 215, width: 200, height: 28 });

  const phoneField = form.createTextField('Phone');
  phoneField.addToPage(page, { x: 230, y: pageHeight - 265, width: 200, height: 28 });

  const deptDropdown = form.createDropdown('Department');
  deptDropdown.addOptions(['الإدارة العامة', 'الموارد البشرية', 'الشؤون المالية', 'تقنية المعلومات']);
  deptDropdown.addToPage(page, { x: 230, y: pageHeight - 315, width: 200, height: 28 });

  const notesField = form.createTextField('Notes');
  notesField.enableMultiline();
  notesField.addToPage(page, { x: 60, y: pageHeight - 438, width: 370, height: 68 });

  const agreeCheck = form.createCheckBox('AgreeTerms');
  agreeCheck.addToPage(page, { x: pageWidth - 58, y: pageHeight - 485, width: 20, height: 20 });

  return await pdfDoc.save();
}

/** Locks a finished PDF behind a password (AES-256): it asks for the password to open, nothing else is restricted. */
export async function protectPdfBytes(pdfBytes: Uint8Array, password: string): Promise<Uint8Array> {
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

  doc.encrypt({ userPassword: password, ownerPassword: password });
  return await doc.save();
}
