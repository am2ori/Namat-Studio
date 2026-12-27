/**
 * Pages of a finished PDF as pictures: one page as a PNG file, or all of them laid out for the printer where nothing
 * can print a PDF file itself (the desktop app on Windows and Linux). Loaded only when it is needed.
 */
import * as pdfjsLib from 'pdfjs-dist';
import { destroyPdfDocument, loadPdfJsDocument } from './pdfEngine';

const POINTS_PER_INCH = 72;

async function drawPage(
  page: pdfjsLib.PDFPageProxy,
  scale: number,
  intent: 'display' | 'print'
): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('No canvas to draw on');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    canvasContext: context,
    viewport,
    intent,
    annotationMode: pdfjsLib.AnnotationMode.ENABLE,
  }).promise;
  return canvas;
}

/** The picture file, and the canvas memory given back at once (a page for the printer takes tens of megabytes). */
async function toFile(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('The picture could not be made');
  return blob;
}

export async function renderPagePng(
  pdfBytes: Uint8Array,
  pageNumber: number,
  targetWidth: number
): Promise<Uint8Array> {
  const doc = await loadPdfJsDocument(pdfBytes, false);
  try {
    const page = await doc.getPage(pageNumber);
    const scale = targetWidth / Math.max(1, page.getViewport({ scale: 1 }).width);
    const file = await toFile(await drawPage(page, scale, 'display'), 'image/png');
    return new Uint8Array(await file.arrayBuffer());
  } finally {
    await destroyPdfDocument(doc);
  }
}

/** Sharp enough for small print, without filling the memory with a long document. */
export function printResolution(pageCount: number): number {
  if (pageCount <= 40) return 300;
  return pageCount <= 150 ? 200 : 150;
}

export interface PaperSize {
  /** In points, as in the PDF. */
  width: number;
  height: number;
}

/** The rules that put one page on each sheet, at its own size, and hide the rest of the app on paper. */
export function printStyle(sizes: PaperSize[]): string {
  const paper = ({ width, height }: PaperSize) => `size: ${width}pt ${height}pt; margin: 0;`;
  return [
    `#print-pages { display: none; }`,
    `@page { ${paper(sizes[0])} }`,
    ...sizes.map((size, i) => `@page paper${i} { ${paper(size)} }`),
    `@media print {`,
    `  html, body { width: auto !important; height: auto !important; min-height: 0 !important;`,
    `    margin: 0 !important; padding: 0 !important; overflow: visible !important; background: #fff !important; }`,
    `  body > *:not(#print-pages) { display: none !important; }`,
    `  #print-pages { display: block; }`,
    `  #print-pages img { display: block; margin: 0 auto; max-width: 100%; max-height: 100vh; object-fit: contain;`,
    `    break-inside: avoid; }`,
    `  #print-pages img + img { break-before: page; }`,
    ...sizes.map(
      ({ width, height }, i) =>
        `  #print-pages img[data-paper="${i}"] { page: paper${i}; width: ${width}pt; height: ${height}pt; }`
    ),
    `}`,
  ].join('\n');
}

export interface PrintOptions {
  /** Opens the print dialog for this window; resolves when it is closed. */
  openDialog: () => Promise<void>;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
}

/** Lays the pages of a PDF out in this window and prints them. Does nothing more once `signal` is aborted. */
export async function printPages(
  pdfBytes: Uint8Array,
  { openDialog, signal, onProgress }: PrintOptions
): Promise<void> {
  document.getElementById('print-pages')?.remove(); // of an earlier print that never reported its end
  const container = document.createElement('div');
  container.id = 'print-pages';
  container.setAttribute('aria-hidden', 'true');
  const style = document.createElement('style');
  const urls: string[] = [];
  const sizes: PaperSize[] = [];

  const doc = await loadPdfJsDocument(pdfBytes, false);
  try {
    const scale = printResolution(doc.numPages) / POINTS_PER_INCH;
    onProgress(0, doc.numPages);
    for (let number = 1; number <= doc.numPages; number++) {
      if (signal.aborted) return;
      const page = await doc.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      let paper = sizes.findIndex((s) => Math.abs(s.width - width) < 1 && Math.abs(s.height - height) < 1);
      if (paper < 0) paper = sizes.push({ width: +width.toFixed(2), height: +height.toFixed(2) }) - 1;

      const picture = await toFile(await drawPage(page, scale, 'print'), 'image/jpeg', 0.95);
      page.cleanup();
      const url = URL.createObjectURL(picture);
      urls.push(url);
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.dataset.paper = String(paper);
      container.append(img);
      await img.decode();
      onProgress(number, doc.numPages);
    }

    style.textContent = printStyle(sizes);
    container.prepend(style);
    document.body.append(container);
    if (!signal.aborted) await openDialog();
  } finally {
    container.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
    await destroyPdfDocument(doc);
  }
}
