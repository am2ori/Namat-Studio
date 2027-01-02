import type { NormalizedPoint, PdfAnnotation } from '../types/pdf';

/**
 * Geometry shared by the screen and the exported PDF, so a drawing looks the same in both.
 * Everything here is pure (no DOM, no canvas) and works on page-normalized coordinates (0..1).
 */

/** The part of an annotation that describes where it is. */
export type AnnotationBox = Pick<PdfAnnotation, 'x' | 'y' | 'width' | 'height' | 'imageDataUrl'> & {
  points?: NormalizedPoint[];
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function translatePoints(points: NormalizedPoint[], dx: number, dy: number): NormalizedPoint[] {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Scales points away from / towards (originX, originY). */
export function scalePointsAbout(
  points: NormalizedPoint[],
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number
): NormalizedPoint[] {
  return points.map((p) => ({
    x: originX + (p.x - originX) * scaleX,
    y: originY + (p.y - originY) * scaleY,
  }));
}

/**
 * Patch that moves an annotation so its box starts at (x, y).
 * Drawings made of points (pen, highlighter, arrow) carry their points with them.
 */
export function moveAnnotationPatch(orig: AnnotationBox, x: number, y: number): Partial<PdfAnnotation> {
  const patch: Partial<PdfAnnotation> = { x, y };
  if (orig.points && orig.points.length > 0) {
    patch.points = translatePoints(orig.points, x - orig.x, y - orig.y);
  }
  return patch;
}

/**
 * A picture's box grows and shrinks in its shape and inside the page: by the side that changed more, and by the sum
 * where one side grew and the other shrank, so that the box never jumps under the finger.
 */
function inShape(orig: AnnotationBox, width: number, height: number): { width: number; height: number } {
  const [dx, dy] = [width / orig.width - 1, height / orig.height - 1];
  const wanted = 1 + (dx * dy < 0 ? dx + dy : Math.abs(dx) >= Math.abs(dy) ? dx : dy);
  const least = Math.min(1, Math.max(0.04 / orig.width, 0.03 / orig.height));
  const most = Math.min((1 - orig.x) / orig.width, (1 - orig.y) / orig.height);
  const factor = Math.max(least, Math.min(wanted, most));
  return { width: orig.width * factor, height: orig.height * factor };
}

/**
 * Patch that resizes an annotation's box to width x height (keeping its top-left corner).
 * Drawings made of points are stretched with the box.
 */
export function resizeAnnotationPatch(
  orig: AnnotationBox,
  width: number,
  height: number
): Partial<PdfAnnotation> {
  if (orig.imageDataUrl && orig.width > 0 && orig.height > 0) return inShape(orig, width, height);
  const patch: Partial<PdfAnnotation> = { width, height };
  if (orig.points && orig.points.length > 0) {
    const sx = orig.width > 0 ? width / orig.width : 1;
    const sy = orig.height > 0 ? height / orig.height : 1;
    patch.points = scalePointsAbout(orig.points, orig.x, orig.y, sx, sy);
  }
  return patch;
}

/** Smallest box around the points, padded and kept inside the page. */
export function boundsOfPoints(
  points: NormalizedPoint[],
  pad = 0.01
): { x: number; y: number; width: number; height: number } {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = clamp01(Math.min(...xs) - pad);
  const maxX = clamp01(Math.max(...xs) + pad);
  const minY = clamp01(Math.min(...ys) - pad);
  const maxY = clamp01(Math.max(...ys) + pad);
  return {
    x: minX,
    y: minY,
    width: Math.max(0.02, maxX - minX),
    height: Math.max(0.02, maxY - minY),
  };
}

/**
 * Where an arrow starts and ends. Arrows drawn by this version store both ends in `points`.
 * Older ones (saved in recent files) had none and always ran left to right across the middle of
 * their box, which is what we fall back to.
 */
export function getArrowEndpoints(ann: AnnotationBox): { start: NormalizedPoint; end: NormalizedPoint } {
  if (ann.points && ann.points.length >= 2) {
    return { start: ann.points[0], end: ann.points[ann.points.length - 1] };
  }
  const midY = ann.y + ann.height / 2;
  return { start: { x: ann.x, y: midY }, end: { x: ann.x + ann.width, y: midY } };
}

export interface ArrowGeometry {
  line: { x1: number; y1: number; x2: number; y2: number };
  /** The three corners of the arrow head; the first is the tip. */
  head: [[number, number], [number, number], [number, number]];
}

/**
 * Line and head of an arrow in page units (points), for a page of widthPt x heightPt.
 * The head is a fixed size in points, so it keeps its shape at any angle and page proportions.
 */
export function computeArrowGeometry(
  start: NormalizedPoint,
  end: NormalizedPoint,
  widthPt: number,
  heightPt: number,
  strokeWidth: number
): ArrowGeometry {
  const sx = start.x * widthPt;
  const sy = start.y * heightPt;
  const ex = end.x * widthPt;
  const ey = end.y * heightPt;

  const length = Math.hypot(ex - sx, ey - sy);
  const dirX = length > 0 ? (ex - sx) / length : 1;
  const dirY = length > 0 ? (ey - sy) / length : 0;

  // never let the head be longer than most of the arrow
  const headLen = Math.min(Math.max(10, strokeWidth * 4), Math.max(length * 0.9, 1));
  const half = headLen * 0.6;
  const baseX = ex - dirX * headLen;
  const baseY = ey - dirY * headLen;
  const perpX = -dirY;
  const perpY = dirX;

  return {
    line: { x1: sx, y1: sy, x2: baseX, y2: baseY },
    head: [
      [ex, ey],
      [baseX + perpX * half, baseY + perpY * half],
      [baseX - perpX * half, baseY - perpY * half],
    ],
  };
}

/**
 * Rotate normalized annotation coordinates when a page is rotated 90° clockwise or counter-clockwise
 */
export function rotateAnnotationsForPage(
  annotations: PdfAnnotation[],
  pageNumber: number,
  deltaDegrees: 90 | -90
): PdfAnnotation[] {
  const rotatePoint = (pt: NormalizedPoint): NormalizedPoint => {
    if (deltaDegrees === 90) {
      return { x: 1 - pt.y, y: pt.x };
    } else {
      return { x: pt.y, y: 1 - pt.x };
    }
  };

  return annotations.map((ann) => {
    if (ann.pageNumber !== pageNumber) return ann;

    let newX = ann.x;
    let newY = ann.y;
    const newW = ann.height;
    const newH = ann.width;

    if (deltaDegrees === 90) {
      newX = Math.max(0, Math.min(1 - newW, 1 - ann.y - ann.height));
      newY = Math.max(0, Math.min(1 - newH, ann.x));
    } else {
      newX = Math.max(0, Math.min(1 - newW, ann.y));
      newY = Math.max(0, Math.min(1 - newH, 1 - ann.x - ann.width));
    }

    // An arrow saved by an older version has no points: give it its two ends first,
    // otherwise rotating its box would turn it into a short horizontal stub.
    let sourcePoints = ann.points;
    if (ann.type === 'arrow' && (!sourcePoints || sourcePoints.length < 2)) {
      const { start, end } = getArrowEndpoints(ann);
      sourcePoints = [start, end];
    }
    const rotatedPoints = sourcePoints ? sourcePoints.map(rotatePoint) : undefined;

    return {
      ...ann,
      x: newX,
      y: newY,
      width: newW,
      height: newH,
      points: rotatedPoints,
    };
  });
}
