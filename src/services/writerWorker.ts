/**
 * The PDF writer (`pdfWriter.ts`) in a worker of its own, which `writerHost.ts` ends after one job: what pdf-lib held
 * to change or write a large file goes back to the system at once. Drawing the edits needs the page (canvas, fonts), so
 * that is asked of the page.
 */
import * as writer from './pdfWriter';
import type { FromWriter, ToWriter } from './writerHost';

const post = (message: FromWriter, give: ArrayBufferLike[] = []) =>
  (self as unknown as Worker).postMessage(message, give as ArrayBuffer[]);

const waiting = new Map<number, (png: Uint8Array | null) => void>();
let asked = 0;

const drawOverlay: writer.DrawOverlay = (...args) =>
  new Promise((resolve) => {
    const id = ++asked;
    waiting.set(id, resolve);
    post({ type: 'draw', id, args });
  });

self.onmessage = async ({ data }: MessageEvent<ToWriter>) => {
  if (data.type === 'drawn') {
    waiting.get(data.id)?.(data.png);
    waiting.delete(data.id);
    return;
  }
  try {
    const args = [...data.args];
    if (data.name === 'exportPdfBytes') args[6] = { ...(args[6] as object), drawOverlay };
    const run = writer[data.name] as (...a: unknown[]) => Promise<unknown>;
    // A check gives back what it was given to look at, so that the page need not keep a second copy meanwhile.
    const answer = await run(...args);
    const result = (data.name === 'verifyPdfOutput' ? args[0] : answer) as Uint8Array;
    post({ type: 'done', result }, [result.buffer]);
  } catch (error) {
    const { name, message } = error as Error;
    post({ type: 'failed', name, message });
  }
};

post({ type: 'ready' });
