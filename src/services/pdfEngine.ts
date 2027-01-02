import { scaleWithin } from './canvasLimit';
import type { PdfContent } from './pdfContent';
import { isNativeContent } from './nativeCopy';
import * as pdfjsLib from 'pdfjs-dist';
// PDF.js worker with one correction for Arabic, written by scripts/sync-pdfjs-assets.mjs on install and before a build
import pdfjsWorkerUrl from '../generated/pdf.worker.min.mjs?url';

import type { PdfFormField, SearchMatch } from '../types/pdf';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import { findInText } from './searchText';
import { readCalculation, readNumberFormat } from './calculations';
import { drawFitted, fitText } from './fitText';
import { withEvenLetters } from './markLayout';

/** What changes and writes PDF files: loaded on first use, see its first comment. */
export const loadPdfWriter = () => import('./pdfWriter');
/** The heavy jobs of the writer, each in a worker that is ended afterwards. */
export const loadWriterHost = () => import('./writerHost');
const loadPageText = () => import('./pageText');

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

/** Opening failed because the file asks for a password; `wrong` when the one given was not it. */
export function passwordAsked(error: unknown): { wrong: boolean } | null {
  const { name, code } = (error ?? {}) as { name?: string; code?: number };
  return name === 'PasswordException' || code === 1 || code === 2 ? { wrong: code === 2 } : null;
}

/**
 * Load a PDF.js document from raw bytes with full local CMap, Standard Fonts, System Fonts, and XFA support.
 * IMPORTANT: In PDF.js, `useSystemFonts` and `disableFontFace` are mutually exclusive
 * (`loadSystemFont` asserts `!this.disableFontFace`), so `useSystemFonts` is set to `!disableFontFace`.
 */
export async function loadPdfJsDocument(
  content: PdfContent,
  disableFontFace = false,
  password?: string
): Promise<pdfjsLib.PDFDocumentProxy> {
  let source: Parameters<typeof pdfjsLib.getDocument>[0] & object;
  if (__MOBILE__ && isNativeContent(content)) {
    const { rangeTransport, PART } = await import('./rangeTransport');
    // Only the parts that are asked for, never the whole file in the background.
    source = {
      range: rangeTransport(content),
      rangeChunkSize: PART,
      disableAutoFetch: true,
      disableStream: true,
    };
  } else {
    source = { data: new Uint8Array(content as Uint8Array) };
  }
  const loadingTask = pdfjsLib.getDocument({
    ...source,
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
  // The boxes on the form's own list are one field when they have one name. A box that was only copied onto a page (a
  // merge, a doubled page) is not on the list: it shares its answer with those of that name on its own page alone.
  const objects = (await pdfDoc.getFieldObjects().catch(() => null)) ?? {};
  const listed = new Set(
    Object.values(objects)
      .flat()
      .map((object) => (object as { id: string }).id)
  );
  // The form's order of calculation, by the names of its fields.
  const order = (await pdfDoc.getCalculationOrderIds?.().catch(() => null)) ?? [];
  const calculationOrder = new Map<string, number>();
  for (const [name, parts] of Object.entries(objects)) {
    const at = order.findIndex((id: string) => (parts as { id: string }[]).some((part) => part.id === id));
    if (at >= 0) calculationOrder.set(name, at);
  }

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
        const turn = ((((viewport.rotation - (ann.rotation || 0)) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
        const before = pageFields.length;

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
          const multiple = Boolean(ann.multiSelect);
          const val = multiple
            ? (Array.isArray(ann.fieldValue) ? ann.fieldValue : [ann.fieldValue])
                .map((v: unknown) => cleanFormUnicodeString(v))
                .filter(Boolean)
                .join('\n')
            : cleanFormUnicodeString(ann.fieldValue);
          pageFields.push({
            ...(multiple ? { multiple } : {}),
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
        if (pageFields.length > before) {
          const made = pageFields[pageFields.length - 1];
          const format = readNumberFormat((ann.actions?.Format ?? []).join('\n'));
          if (format) made.numberFormat = format;
          const script = (ann.actions?.Calculate ?? []).join('\n');
          if (script) {
            const calculation = readCalculation(script);
            if (calculation) {
              made.calculation = calculation;
              const order = calculationOrder.get(made.fieldName);
              if (order !== undefined) made.calculationOrder = order;
            } else {
              // Only the script could fill it: the person may, also where the form locked it.
              made.calculatedElsewhere = true;
              made.readOnly = false;
            }
          }
          if (turn) made.turn = turn;
          made.group = listed.has(String(ann.id)) ? made.fieldName : `${made.fieldName}@${pageNumber}`;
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
  const { readPageText } = await loadPageText();
  const map = new Map<number, string>();
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    if (shouldCancel?.()) return map;
    try {
      const page = await pdfDoc.getPage(i);
      const { items } = await page.getTextContent({ disableNormalization: true });
      map.set(i, readPageText(items as TextItem[]).text);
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

/** Words of context kept around a match in the result list (in characters, before and after). */
const SNIPPET_BEFORE = 25;
const SNIPPET_AFTER = 35;
const SNIPPET_MARK = '...';

/**
 * Finds EVERY occurrence of `query` across all pages (see `findInText`). Each hit carries a snippet of the page text
 * around it and where the hit sits inside that snippet. Pure: used by search and unit tests.
 */
export function findSearchMatches(query: string, pagesText: Map<number, string>): SearchMatch[] {
  if (!query.trim()) return [];
  const sortedPages = Array.from(pagesText.keys()).sort((a, b) => a - b);
  return sortedPages.flatMap((pageNumber) => {
    const text = pagesText.get(pageNumber) ?? '';
    return findInText(query, text).map(({ start, end }, occurrenceIndexInPage) => {
      const from = Math.max(0, start - SNIPPET_BEFORE);
      return {
        pageNumber,
        snippet: SNIPPET_MARK + text.slice(from, Math.min(text.length, end + SNIPPET_AFTER)) + SNIPPET_MARK,
        occurrenceIndexInPage,
        snippetHighlight: {
          start: SNIPPET_MARK.length + start - from,
          end: SNIPPET_MARK.length + end - from,
        },
      };
    });
  });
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
    // A large page zoomed in is drawn less sharply rather than not at all.
    const dpr = scaleWithin(viewport.width, viewport.height, Math.min(window.devicePixelRatio || 1, 2));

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
  const scale = scaleWithin(
    unscaledViewport.width,
    unscaledViewport.height,
    targetWidth / Math.max(1, unscaledViewport.width)
  );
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

export { rotateAnnotationsForPage } from './annotationGeometry';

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
      turn: (((field.turn ?? 0) + deltaDegrees + 360) % 360) as 0 | 90 | 180 | 270,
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
  const stamp = Date.now();
  const cloned = items
    .filter((item) => item.pageNumber === duplicatedPageNumber)
    .map((item, idx) => ({
      ...item,
      id: `${item.id}_dup_${Date.now()}_${idx}`,
      pageNumber: duplicatedPageNumber + 1,
      // The copy of a form's box is a field of its own in the saved file.
      ...('group' in item ? { group: `${String(item.group)}+copy${stamp}` } : {}),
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
  const ctx = withEvenLetters(canvas.getContext('2d')!);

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
  const font = (weight: number) => (size: number) => `${weight} ${size}px "Tajawal", "Cairo", sans-serif`;
  const title = fitText(options.titleAr, { width: 484, height: 88, size: 44, twoLinesBelow: 30 }, font(800));
  ctx.font = font(800)(title.size);
  const middle = options.includeDate ? 86 : options.subtitleText ? 100 : 120;
  drawFitted(ctx, title, canvas.width / 2, title.lines.length > 1 ? Math.min(middle, 84) : middle);

  const dateStr = new Date().toLocaleDateString(options.locale || 'ar-SA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sub = [options.subtitleText, options.includeDate && dateStr].filter(Boolean).join(' • ');

  const below = fitText(sub, { width: 484, height: 44, size: 22, twoLinesBelow: 17 }, font(700));
  ctx.font = font(700)(below.size);
  drawFitted(ctx, below, canvas.width / 2, 148);
  ctx.restore();

  return canvas.toDataURL('image/png');
}
