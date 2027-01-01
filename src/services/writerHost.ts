/**
 * Runs a job of the PDF writer. The phone apps run it in a worker that is ended afterwards, so that its memory goes back
 * at once: holding it is what ends the page on a phone. Where no worker can be started, and in the desktop and web app,
 * where a worker would only make saving slower, the writer runs in the page.
 */
import type * as Writer from './pdfWriter';
import type { CompressionLevel, CompressResult, Rasterizer } from './compressPdf';
import { InvalidPdfOutputError } from './pdfOutputError';

export type Job =
  | 'exportPdfBytes'
  | 'verifyPdfOutput'
  | 'protectPdfBytes'
  | 'extractPagesBytes'
  | 'rotatePageBytes'
  | 'rotateAllPagesBytes'
  | 'deletePageBytes'
  | 'duplicatePageBytes'
  | 'movePageBytes'
  | 'insertBlankPageBytes'
  | 'mergePdfFilesBytes'
  | 'editPages'
  | 'compressPdfBytes';

/** What a job asks of the page while it runs, beside the drawing of edits. */
export interface PageHelp {
  rasterize: Rasterizer;
  onProgress?: (done: number, total: number) => void;
}

/** What the page made for the worker. */
export type Drawn = Uint8Array | Writer.Overlay | null;

export type ToWriter =
  { type: 'run'; name: Job; args: unknown[] } | { type: 'drawn'; id: number; png: Drawn };
// `drawn` answers both `draw` and `raster`: the tiles of a page, or one picture, for a number.

export type FromWriter =
  | { type: 'ready' }
  | { type: 'draw'; id: number; args: Parameters<Writer.DrawOverlay> }
  | { type: 'raster'; id: number; args: Parameters<Rasterizer> }
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; result: Uint8Array | CompressResult | Writer.MergedPdf }
  | { type: 'failed'; name: string; message: string };

/** For a verify, the result is what was checked; for every other job, what it made. */
type Result = Uint8Array;

async function inPage(name: Job, args: unknown[], help?: PageHelp): Promise<Result> {
  if (name === 'compressPdfBytes') {
    const { compressPdfBytes } = await import('./compressPdf');
    const [bytes, level] = args as [Uint8Array, CompressionLevel];
    return compressPdfBytes(bytes, level, help!.rasterize, help!.onProgress) as unknown as Promise<Result>;
  }
  const writer = await import('./pdfWriter');
  const answer = await (writer[name] as (...a: unknown[]) => Promise<unknown>)(...args);
  return (name === 'verifyPdfOutput' ? args[0] : answer) as Result;
}

/** Set by the phone apps (`mobile/startWriterWorker.ts`): the desktop and web app have no such worker. */
let workerFactory: (() => Worker) | null = null;
export const setWriterWorker = (factory: () => Worker) => void (workerFactory = factory);

function startWorker(): Worker | null {
  try {
    return typeof Worker === 'undefined' || !workerFactory ? null : workerFactory();
  } catch (error) {
    console.warn('No worker for the PDF writer:', error);
    return null;
  }
}

/**
 * Below this, all arrays of a job together, the page does it: memory is no concern there, and starting a worker is felt
 * at every turn of a page.
 */
export const WORKER_FROM = 20 * 1024 * 1024;
/** A worker that says nothing is not going to: some web views neither start a module worker nor report it. */
export const READY_WITHIN_MS = 10_000;

const sizeOf = (value: unknown): number =>
  value instanceof Uint8Array
    ? value.byteLength
    : Array.isArray(value)
      ? value.reduce((sum: number, item) => sum + sizeOf(item), 0)
      : 0;

/**
 * `give`: arrays the caller has no further use for. They move to the worker instead of being copied, and are empty
 * afterwards. A verify moves its array there and back, so the caller goes on with what is returned.
 */
export function runWriter(
  name: Job,
  args: unknown[],
  give: Uint8Array[] = [],
  help?: PageHelp
): Promise<Result> {
  const worker = sizeOf(args) < WORKER_FROM ? null : startWorker();
  if (!worker) return inPage(name, args, help);
  return new Promise<Result>((resolve, reject) => {
    /** The job was handed over: arrays may have moved, and doing it a second time here could end the page. */
    let running = false;
    let over = false;
    const end = () => {
      over = true;
      clearTimeout(timer);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    };
    /** The worker does not do it. The page does, as long as the job was not handed over. */
    const giveUp = (why: unknown) => {
      if (over) return;
      end();
      if (running) reject(why instanceof Error ? why : new Error(String(why)));
      else {
        console.warn('No worker for the PDF writer:', why);
        inPage(name, args, help).then(resolve, reject);
      }
    };
    const timer = setTimeout(() => giveUp('it did not start'), READY_WITHIN_MS);
    worker.onerror = (event) => giveUp(event.message || 'The PDF writer stopped');
    worker.onmessageerror = () => giveUp(new Error('The answer of the PDF writer cannot be read'));
    worker.onmessage = async ({ data }: MessageEvent<FromWriter>) => {
      if (over) return;
      try {
        if (data.type === 'ready') {
          clearTimeout(timer);
          const moved = name === 'verifyPdfOutput' ? [args[0] as Uint8Array] : give;
          worker.postMessage(
            { type: 'run', name, args } satisfies ToWriter,
            moved.map((bytes) => bytes.buffer as ArrayBuffer)
          );
          running = true;
        } else if (data.type === 'progress') {
          help?.onProgress?.(data.done, data.total);
        } else if (data.type === 'draw' || data.type === 'raster') {
          const png =
            data.type === 'draw'
              ? await (await import('./pdfWriter')).drawOverlayOnPage(...data.args)
              : // A picture that cannot be handled keeps its original data.
                await help!.rasterize(...data.args).catch(() => null);
          if (over) return;
          const pictures = png instanceof Uint8Array ? [png] : (png?.tiles.map((tile) => tile.png) ?? []);
          worker.postMessage(
            { type: 'drawn', id: data.id, png } satisfies ToWriter,
            pictures.map((picture) => picture.buffer as ArrayBuffer)
          );
        } else {
          end();
          if (data.type === 'done') resolve(data.result as Result);
          else if (data.name === 'InvalidPdfOutputError') reject(new InvalidPdfOutputError(data.message));
          else reject(Object.assign(new Error(data.message), { name: data.name }));
        }
      } catch (error) {
        giveUp(error);
      }
    };
  });
}

/** The jobs of the writer that change pages, to be called as the writer itself is. `give` as for `runWriter`. */
export function writerFor(give: Uint8Array[]) {
  const job =
    (name: Job) =>
    (...args: unknown[]) =>
      runWriter(
        name,
        args,
        give.filter((bytes) => args.includes(bytes))
      );
  const names = [
    'rotatePageBytes',
    'rotateAllPagesBytes',
    'deletePageBytes',
    'duplicatePageBytes',
    'movePageBytes',
    'insertBlankPageBytes',
    'mergePdfFilesBytes',
  ] as const;
  return Object.fromEntries(names.map((name) => [name, job(name)])) as unknown as Pick<
    typeof Writer,
    (typeof names)[number]
  >;
}

/** A lighter copy (`compressPdf.ts`), made like any other job; the page draws the pictures anew. */
export const compressInWriter = async (
  pdfBytes: Uint8Array,
  level: CompressionLevel,
  help: PageHelp
): Promise<CompressResult> =>
  (await runWriter('compressPdfBytes', [pdfBytes, level], [pdfBytes], help)) as unknown as CompressResult;
