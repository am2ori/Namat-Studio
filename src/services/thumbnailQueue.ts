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
  /** How many lists ask for each page: on a tablet the strip and the grid ask this one queue. */
  private askers = new Map<number, number>();
  private running = 0;
  private disposed = false;

  constructor(
    private readonly render: (pageNumber: number) => Promise<string>,
    private readonly onResult: (pageNumber: number, dataUrl: string) => void,
    private readonly concurrency = 2
  ) {}

  request(pageNumber: number): void {
    if (this.disposed) return;
    this.askers.set(pageNumber, (this.askers.get(pageNumber) ?? 0) + 1);
    if (this.requested.has(pageNumber)) return;
    this.requested.add(pageNumber);
    this.queue.push(pageNumber);
    this.pump();
  }

  /**
   * Withdraws one asker's request, once for each `request`. A page that nobody else asks for and that has not started
   * yet is dropped; running and finished pages are unaffected.
   */
  cancel(pageNumber: number): void {
    const others = (this.askers.get(pageNumber) ?? 0) - 1;
    if (others > 0) {
      this.askers.set(pageNumber, others);
      return;
    }
    this.askers.delete(pageNumber);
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
    this.askers.clear();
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
