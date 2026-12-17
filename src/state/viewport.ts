import type { PageViewMode } from '../types/pdf';

let viewportElement: HTMLElement | null = null;

/** The scrolling area the pages are shown in (a ref callback for it); used to fit pages to its width. */
export function setViewportElement(element: HTMLElement | null): void {
  viewportElement = element;
}

export const MIN_FIT_SCALE = 0.35;
export const MAX_FIT_SCALE = 1.35;

/** The zoom at which a page of `pageWidthPt` fills `availableWidth` (two pages side by side in two-page mode). */
export function fitScale(opts: {
  pageWidthPt: number;
  mode: PageViewMode;
  availableWidth: number;
  windowWidth: number;
}): number {
  const horizontalPadding = opts.windowWidth < 640 ? 20 : 52;
  const divisor = opts.mode === 'two-page' ? opts.pageWidthPt * 2 + 24 : opts.pageWidthPt;
  const targetWidth = Math.max(260, opts.availableWidth - horizontalPadding);
  const fitted = targetWidth / Math.max(1, divisor);
  return Math.max(MIN_FIT_SCALE, Math.min(MAX_FIT_SCALE, +fitted.toFixed(2)));
}

/** Auto-fit zoom for the page area as it is on screen right now. */
export function computeFitScale(pageWidthPt: number, mode: PageViewMode): number {
  return fitScale({
    pageWidthPt,
    mode,
    availableWidth: viewportElement ? viewportElement.clientWidth : window.innerWidth,
    windowWidth: window.innerWidth,
  });
}
