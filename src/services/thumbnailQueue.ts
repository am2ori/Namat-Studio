/**
 * Demand-driven thumbnail renderer.
 *
 * Thumbnails used to be rendered eagerly for every page, one after another, re-rendering the whole app
 * after each one. This queue renders only what the UI asks for (pages that are visible in a list),
 * a few at a time, and forgets requests that are cancelled before they start (page scrolled away).
 */
export class ThumbnailQueue {
  private queue: number[] = [];
  /** Pages that are queued, rendering or done: never rendered twice. */
  private requested = new Set<number>();
  private running = 0;
  private disposed = false;

  constructor(
    private readonly render: (pageNumber: number) => Promise<string>,
    private readonly onResult: (pageNumber: number, dataUrl: string) => void,
    private readonly concurrency = 2
  ) {}

  request(pageNumber: number): void {
    if (this.disposed || this.requested.has(pageNumber)) return;
    this.requested.add(pageNumber);
    this.queue.push(pageNumber);
    this.pump();
  }

  /** Drops a request that has not started yet. Already running or finished pages are unaffected. */
  cancel(pageNumber: number): void {
    const index = this.queue.indexOf(pageNumber);
    if (index === -1) return;
    this.queue.splice(index, 1);
    this.requested.delete(pageNumber);
  }

  /** Stops everything; results of renders still in flight are discarded. */
  dispose(): void {
    this.disposed = true;
    this.queue = [];
    this.requested.clear();
  }

  private pump(): void {
    while (!this.disposed && this.running < this.concurrency && this.queue.length > 0) {
      const pageNumber = this.queue.shift() as number;
      this.running++;
      this.render(pageNumber)
        .then((dataUrl) => {
          if (!this.disposed && dataUrl) this.onResult(pageNumber, dataUrl);
        })
        .catch((err) => {
          // Not retried: the page stays in `requested` so a broken page cannot loop forever.
          if (!this.disposed) console.error(`Thumbnail for page ${pageNumber} failed:`, err);
        })
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }
}
