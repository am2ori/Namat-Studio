/**
 * The PDF writer (`pdfWriter.ts`) in a worker of its own, which `writerHost.ts` ends after one job: what pdf-lib held
 * to change or write a large file goes back to the system at once. Drawing the edits needs the page (canvas, fonts), so
 * that is asked of the page.
 */
import { compressPdfBytes, type CompressionLevel, type Rasterizer } from './compressPdf';
import * as writer from './pdfWriter';
import type { Drawn, FromWriter, ToWriter } from './writerHost';

const post = (message: FromWriter, give: ArrayBufferLike[] = []) =>
  (self as unknown as Worker).postMessage(message, give as ArrayBuffer[]);

const waiting = new Map<number, (png: Drawn) => void>();
let asked = 0;

/** Asks the page for a picture and waits for it. */
const ask = (message: (id: number) => FromWriter, give: ArrayBufferLike[] = []) =>
  new Promise<Drawn>((resolve) => {
    const id = ++asked;
    waiting.set(id, resolve);
    post(message(id), give);
  });

const drawOverlay: writer.DrawOverlay = async (...args) =>
  (await ask((id) => ({ type: 'draw', id, args }))) as Awaited<ReturnType<writer.DrawOverlay>>;

const rasterize: Rasterizer = (source, target, quality) => {
  // A copy of the picture alone: what it lies in is the whole document.
  const own = (source.kind === 'jpeg' ? source.bytes : source.samples).slice();
  const picture = source.kind === 'jpeg' ? { ...source, bytes: own } : { ...source, samples: own };
  return ask(
    (id) => ({ type: 'raster', id, args: [picture, target, quality] }),
    [own.buffer]
  ) as Promise<Uint8Array | null>;
};

self.onmessage = async ({ data }: MessageEvent<ToWriter>) => {
  if (data.type === 'drawn') {
    waiting.get(data.id)?.(data.png);
    waiting.delete(data.id);
    return;
  }
  try {
    if (data.name === 'compressPdfBytes') {
      const [bytes, level] = data.args as [Uint8Array, CompressionLevel];
      const result = await compressPdfBytes(bytes, level, rasterize, (done, total) =>
        post({ type: 'progress', done, total })
      );
      post({ type: 'done', result }, [result.bytes.buffer]);
      return;
    }
    const args = [...data.args];
    if (data.name === 'exportPdfBytes') args[6] = { ...(args[6] as object), drawOverlay };
    const run = writer[data.name] as (...a: unknown[]) => Promise<unknown>;
    // A check gives back what it was given to look at, so that the page need not keep a second copy meanwhile.
    const answer = await run(...args);
    const result = (data.name === 'verifyPdfOutput' ? args[0] : answer) as Uint8Array | writer.MergedPdf;
    post({ type: 'done', result }, [result instanceof Uint8Array ? result.buffer : result.bytes.buffer]);
  } catch (error) {
    const { name, message } = error as Error;
    post({ type: 'failed', name, message });
  }
};

post({ type: 'ready' });
