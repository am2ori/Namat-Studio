import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compressInWriter,
  READY_WITHIN_MS,
  runWriter,
  setWriterWorker,
  WORKER_FROM,
  type FromWriter,
  type ToWriter,
} from '../../src/services/writerHost';

const inPage = vi.hoisted(() => vi.fn(async () => new Uint8Array([7])));
vi.mock('../../src/services/pdfWriter', () => ({
  rotatePageBytes: inPage,
  drawOverlayOnPage: async () => new Uint8Array([1]),
}));

/** Says only what a test makes it say. */
function standIn() {
  const worker = {
    onmessage: null as ((event: { data: FromWriter }) => void) | null,
    onerror: null as ((event: { message: string }) => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage: vi.fn<(message: ToWriter) => void>(),
    terminate: vi.fn(),
    say: (data: FromWriter) => worker.onmessage?.({ data }),
  };
  setWriterWorker(() => worker as unknown as Worker);
  return worker;
}

const large = () => new Uint8Array(WORKER_FROM);
let outcome: Promise<unknown>;
const run = (bytes: Uint8Array = large()) => {
  outcome = runWriter('rotatePageBytes', [bytes, 1, 90]).catch((error: Error) => error.message);
};

beforeEach(() => {
  vi.stubGlobal('Worker', class {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  inPage.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the writer in a worker', () => {
  it('does a large job there, and ends the worker', async () => {
    const worker = standIn();
    run();
    worker.say({ type: 'ready' });
    worker.say({ type: 'done', result: new Uint8Array([2]) });

    expect(await outcome).toEqual(new Uint8Array([2]));
    expect(worker.terminate).toHaveBeenCalled();
    expect(inPage).not.toHaveBeenCalled();
  });

  it('leaves a small job to the page: no worker is started', async () => {
    const worker = standIn();
    run(new Uint8Array(WORKER_FROM - 1));

    expect(await outcome).toEqual(new Uint8Array([7]));
    expect(worker.onmessage).toBeNull();
  });

  it('does the job in the page when the worker says nothing, and a late "ready" does nothing', async () => {
    vi.useFakeTimers();
    const worker = standIn();
    run();
    const late = worker.onmessage!;
    await vi.advanceTimersByTimeAsync(READY_WITHIN_MS);

    expect(await outcome).toEqual(new Uint8Array([7]));
    expect(worker.terminate).toHaveBeenCalled();
    late({ data: { type: 'ready' } });
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(inPage).toHaveBeenCalledTimes(1);
  });

  it('does the job in the page when it cannot be handed over', async () => {
    const worker = standIn();
    worker.postMessage.mockImplementation(() => {
      throw new Error('could not be cloned');
    });
    run();
    worker.say({ type: 'ready' });

    expect(await outcome).toEqual(new Uint8Array([7]));
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('fails the job, and does not do it twice, when a picture of a page cannot be handed over', async () => {
    const worker = standIn();
    run();
    worker.say({ type: 'ready' });
    worker.postMessage.mockImplementation(() => {
      throw new Error('already moved');
    });
    worker.say({ type: 'draw', id: 1, args: [] as never });

    expect(await outcome).toBe('already moved');
    expect(worker.terminate).toHaveBeenCalled();
    expect(inPage).not.toHaveBeenCalled();
  });

  it('fails the job when an answer cannot be read', async () => {
    const worker = standIn();
    run();
    worker.say({ type: 'ready' });
    worker.onmessageerror!();

    expect(await outcome).toContain('cannot be read');
    expect(inPage).not.toHaveBeenCalled();
  });
});

describe('making a file lighter in the worker', () => {
  const rasterize = vi.fn(async () => new Uint8Array([3]));
  const onProgress = vi.fn();

  it('draws the pictures in the page, says how far it is, and hands back the result', async () => {
    const worker = standIn();
    const done = compressInWriter(large(), 'balanced', { rasterize, onProgress });
    worker.say({ type: 'ready' });
    worker.say({ type: 'raster', id: 4, args: [] as never });
    worker.say({ type: 'progress', done: 1, total: 2 });
    await vi.waitFor(() =>
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        { type: 'drawn', id: 4, png: new Uint8Array([3]) },
        expect.anything()
      )
    );
    const result = { bytes: new Uint8Array([9]), before: 2, after: 1, imagesFound: 1, imagesShrunk: 1 };
    worker.say({ type: 'done', result });

    expect(await done).toEqual(result);
    expect(onProgress).toHaveBeenCalledWith(1, 2);
  });
});
