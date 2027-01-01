import { describe, expect, it, vi } from 'vitest';
import { ThumbnailQueue } from '../../src/services/thumbnailQueue';

const tick = () => new Promise((r) => setTimeout(r, 0));

function makeQueue(concurrency = 1) {
  const started: number[] = [];
  const results: Array<[number, string]> = [];
  const releases = new Map<number, (v: string) => void>();
  const queue = new ThumbnailQueue(
    (page) =>
      new Promise<string>((resolve) => {
        started.push(page);
        releases.set(page, resolve);
      }),
    (page, url) => results.push([page, url]),
    concurrency
  );
  return { queue, started, results, finish: (p: number) => releases.get(p)!(`img${p}`) };
}

describe('ThumbnailQueue', () => {
  it('renders each requested page once, in request order', async () => {
    const { queue, started, results, finish } = makeQueue();
    queue.request(3);
    queue.request(1);
    queue.request(3); // duplicate while in flight
    expect(started).toEqual([3]);
    finish(3);
    await tick();
    expect(started).toEqual([3, 1]);
    finish(1);
    await tick();
    queue.request(1); // already done
    expect(started).toEqual([3, 1]);
    expect(results).toEqual([
      [3, 'img3'],
      [1, 'img1'],
    ]);
  });

  it('respects the concurrency limit', () => {
    const { queue, started } = makeQueue(2);
    [1, 2, 3, 4].forEach((p) => queue.request(p));
    expect(started).toEqual([1, 2]);
  });

  it('drops queued requests that are cancelled, and lets them be requested again', async () => {
    const { queue, started, finish } = makeQueue();
    queue.request(1);
    queue.request(2);
    queue.cancel(2);
    finish(1);
    await tick();
    expect(started).toEqual([1]);
    queue.request(2);
    expect(started).toEqual([1, 2]);
  });

  it('ignores cancel for a page that is already rendering', async () => {
    const { queue, results, finish } = makeQueue();
    queue.request(1);
    queue.cancel(1);
    finish(1);
    await tick();
    expect(results).toEqual([[1, 'img1']]);
  });

  it('discards results after dispose and starts nothing new', async () => {
    const { queue, started, results, finish } = makeQueue();
    queue.request(1);
    queue.request(2);
    queue.dispose();
    finish(1);
    await tick();
    queue.request(3);
    expect(started).toEqual([1]);
    expect(results).toEqual([]);
  });

  it('keeps going after a failed render and does not retry the broken page', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const results: Array<[number, string]> = [];
    const render = vi.fn(async (page: number) => {
      if (page === 1) throw new Error('boom');
      return `img${page}`;
    });
    const queue = new ThumbnailQueue(render, (p, u) => results.push([p, u]), 1);
    queue.request(1);
    queue.request(2);
    await tick();
    await tick();
    queue.request(1);
    await tick();
    expect(results).toEqual([[2, 'img2']]);
    expect(render).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
  });

  it('keeps a page that a second list still asks for', async () => {
    const drawn: number[] = [];
    const queue = new ThumbnailQueue(
      async (page) => {
        drawn.push(page);
        return 'x';
      },
      () => {},
      1
    );
    queue.request(1); // running: what follows waits
    queue.request(2);
    queue.request(2);
    queue.cancel(2);
    queue.request(3);
    queue.cancel(3);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(drawn).toEqual([1, 2]);
  });
});
