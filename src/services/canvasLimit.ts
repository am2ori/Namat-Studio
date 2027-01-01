/**
 * Safari and iOS give a canvas of more than 16,777,216 pixels no picture at all, and say nothing. No canvas of the app
 * is made larger than this: what would be is drawn smaller, or in parts.
 */
export const MAX_CANVAS_PIXELS = 16_000_000;

/** The wanted scale, or the largest at which a picture of this size still fits on a canvas. */
export function scaleWithin(width: number, height: number, wanted: number): number {
  return Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height)));
}
