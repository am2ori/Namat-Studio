/** A saved page as a program that is not ours shows it: PDF.js, served to the page from node_modules. */
import type { Page } from '@playwright/test';

const servePdfjs = (page: Page) =>
  page.route('**/__pdfjs/*', (route) =>
    route.fulfill({
      path: `node_modules/pdfjs-dist/build/${route.request().url().split('/').pop()}`,
      contentType: 'text/javascript',
    })
  );

/**
 * Where the pure green of a mark is on a page (the first), as parts of its width and height, with the part of the page it
 * covers. `null`: there is none.
 */
export async function greenOn(page: Page, bytes: Uint8Array, pageNumber = 1) {
  await servePdfjs(page);
  return page.evaluate(
    async ([data, number]) => {
      const url = '/__pdfjs/pdf.min.mjs';
      const pdfjs = await import(/* @vite-ignore */ url);
      pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
      const task = pdfjs.getDocument({ data: new Uint8Array(data) });
      const first = await (await task.promise).getPage(number);
      const own = first.getViewport({ scale: 1 });
      const viewport = first.getViewport({ scale: 600 / Math.max(own.width, own.height) });
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [viewport.width, viewport.height];
      const context = canvas.getContext('2d')!;
      await first.render({ canvasContext: context, viewport }).promise;
      const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
      let [count, sumX, sumY] = [0, 0, 0];
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 1] > pixels[i] + 50 && pixels[i + 1] > pixels[i + 2] + 20) {
          count++;
          sumX += (i / 4) % canvas.width;
          sumY += Math.floor(i / 4 / canvas.width);
        }
      }
      await task.destroy();
      return count
        ? {
            x: sumX / count / canvas.width,
            y: sumY / count / canvas.height,
            share: count / (pixels.length / 4),
          }
        : null;
    },
    [Array.from(bytes), pageNumber] as const
  );
}

/** The middle of the first annotation of the first page, as parts of the page as PDF.js shows it. */
export function placeOnScreen(page: Page, bytes: Uint8Array) {
  return page.evaluate(async (data) => {
    const url = '/__pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
    const task = pdfjs.getDocument({ data: new Uint8Array(data) });
    const first = await (await task.promise).getPage(1);
    const viewport = first.getViewport({ scale: 1 });
    const [annotation] = await first.getAnnotations();
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(annotation.rect);
    await task.destroy();
    return { x: (x1 + x2) / 2 / viewport.width, y: (y1 + y2) / 2 / viewport.height };
  }, Array.from(bytes));
}

/** The lines of text of the first page, as PDF.js (and so this app's search) reads them. */
export async function textOf(page: Page, bytes: Uint8Array): Promise<string[]> {
  await servePdfjs(page);
  return page.evaluate(async (data) => {
    const url = '/__pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
    const task = pdfjs.getDocument({ data: new Uint8Array(data) });
    const first = await (await task.promise).getPage(1);
    const content = await first.getTextContent();
    const lines = new Map<number, string>();
    for (const item of content.items as { str: string; transform: number[] }[]) {
      if (!item.str) continue;
      const at = Math.round(item.transform[5]);
      lines.set(at, (lines.get(at) ?? '') + item.str);
    }
    await task.destroy();
    return [...lines.values()].map((line) => line.trim());
  }, Array.from(bytes));
}

/** How far the blue of a watermark reaches from side to side of the first page, as parts of its width. */
export async function blueReach(page: Page, bytes: Uint8Array) {
  await servePdfjs(page);
  return page.evaluate(async (data) => {
    const url = '/__pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
    const task = pdfjs.getDocument({ data: new Uint8Array(data) });
    const first = await (await task.promise).getPage(1);
    const viewport = first.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [viewport.width, viewport.height];
    const context = canvas.getContext('2d')!;
    await first.render({ canvasContext: context, viewport }).promise;
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height);
    let [left, right] = [canvas.width, 0];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] < pixels[i] + 15) continue;
      const x = (i / 4) % canvas.width;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
    }
    await task.destroy();
    return { left: left / canvas.width, right: right / canvas.width };
  }, Array.from(bytes));
}

/** Where the topmost words of the first page begin, as a part of its width. */
export async function firstWordsBegin(page: Page, bytes: Uint8Array): Promise<number> {
  await servePdfjs(page);
  return page.evaluate(async (data) => {
    const url = '/__pdfjs/pdf.min.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/__pdfjs/pdf.worker.min.mjs';
    const task = pdfjs.getDocument({ data: new Uint8Array(data) });
    const first = await (await task.promise).getPage(1);
    const { items } = (await first.getTextContent()) as { items: { str: string; transform: number[] }[] };
    const words = items.filter((item) => item.str.trim());
    const top = Math.max(...words.map((item) => item.transform[5]));
    const begin = Math.min(...words.filter((w) => top - w.transform[5] < 1).map((w) => w.transform[4]));
    await task.destroy();
    return begin / first.getViewport({ scale: 1 }).width;
  }, Array.from(bytes));
}
