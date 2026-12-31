import { describe, expect, it } from 'vitest';
import {
  boundsOfPoints,
  computeArrowGeometry,
  getArrowEndpoints,
  moveAnnotationPatch,
  resizeAnnotationPatch,
  scalePointsAbout,
  translatePoints,
} from '../../src/services/annotationGeometry';

const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('moving and resizing drawings', () => {
  const stroke = {
    x: 0.2,
    y: 0.3,
    width: 0.2,
    height: 0.1,
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.3, y: 0.35 },
      { x: 0.4, y: 0.4 },
    ],
  };

  it('translates points by the same offset as the box', () => {
    const patch = moveAnnotationPatch(stroke, 0.5, 0.1);
    expect(patch.x).toBe(0.5);
    expect(patch.y).toBe(0.1);
    close(patch.points![0].x, 0.5);
    close(patch.points![0].y, 0.1);
    close(patch.points![2].x, 0.7);
    close(patch.points![2].y, 0.2);
  });

  it('leaves annotations without points as plain x / y patches', () => {
    expect(moveAnnotationPatch({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, 0.3, 0.4)).toEqual({
      x: 0.3,
      y: 0.4,
    });
    expect(resizeAnnotationPatch({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, 0.4, 0.3)).toEqual({
      width: 0.4,
      height: 0.3,
    });
  });

  it('stretches points about the top-left corner when the box is resized', () => {
    const patch = resizeAnnotationPatch(stroke, 0.4, 0.05);
    expect(patch.width).toBe(0.4);
    expect(patch.height).toBe(0.05);
    // first point is the corner: it stays; the last point sits on the far corner of the new box
    close(patch.points![0].x, 0.2);
    close(patch.points![0].y, 0.3);
    close(patch.points![2].x, 0.6);
    close(patch.points![2].y, 0.35);
  });

  it('does not divide by zero for degenerate boxes', () => {
    const patch = resizeAnnotationPatch(
      { x: 0.5, y: 0.5, width: 0, height: 0, points: [{ x: 0.5, y: 0.5 }] },
      0.2,
      0.2
    );
    expect(patch.points![0]).toEqual({ x: 0.5, y: 0.5 });
  });

  it('does not mutate its input', () => {
    const copy = JSON.parse(JSON.stringify(stroke));
    moveAnnotationPatch(stroke, 0.9, 0.9);
    resizeAnnotationPatch(stroke, 0.9, 0.9);
    expect(stroke).toEqual(copy);
  });

  it('helpers on raw points', () => {
    expect(translatePoints([{ x: 0, y: 0 }], 0.1, 0.2)).toEqual([{ x: 0.1, y: 0.2 }]);
    expect(scalePointsAbout([{ x: 0.5, y: 0.5 }], 0.25, 0.25, 2, 4)).toEqual([{ x: 0.75, y: 1.25 }]);
  });
});

describe('boundsOfPoints', () => {
  it('pads the box and keeps it inside the page', () => {
    const b = boundsOfPoints([
      { x: 0.005, y: 0.5 },
      { x: 0.995, y: 0.5 },
    ]);
    expect(b.x).toBe(0);
    close(b.width, 1);
    close(b.y, 0.49);
    close(b.height, 0.02);
  });

  it('never returns a zero-size box (a vertical or horizontal line)', () => {
    const b = boundsOfPoints([
      { x: 0.5, y: 0.2 },
      { x: 0.5, y: 0.6 },
    ]);
    expect(b.width).toBeGreaterThanOrEqual(0.02);
  });
});

describe('arrows', () => {
  it('uses the stored endpoints', () => {
    const { start, end } = getArrowEndpoints({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      points: [
        { x: 0.8, y: 0.9 },
        { x: 0.1, y: 0.2 },
      ],
    });
    expect(start).toEqual({ x: 0.8, y: 0.9 });
    expect(end).toEqual({ x: 0.1, y: 0.2 });
  });

  it('falls back to a left-to-right line across the box for arrows saved by older versions', () => {
    const { start, end } = getArrowEndpoints({ x: 0.2, y: 0.4, width: 0.3, height: 0.1 });
    expect(start).toEqual({ x: 0.2, y: 0.45 });
    expect(end.x).toBeCloseTo(0.5, 10);
    expect(end.y).toBeCloseTo(0.45, 10);
  });

  it('puts the head tip on the end point and keeps the head the same size at any angle', () => {
    const W = 600;
    const H = 800;
    const sizes: number[] = [];
    for (const end of [
      { x: 0.9, y: 0.1 }, // up-right
      { x: 0.1, y: 0.1 }, // up-left
      { x: 0.1, y: 0.9 }, // down-left
      { x: 0.5, y: 0.9 }, // straight down
    ]) {
      const g = computeArrowGeometry({ x: 0.5, y: 0.5 }, end, W, H, 3);
      close(g.head[0][0], end.x * W);
      close(g.head[0][1], end.y * H);
      // the line runs from the start towards the head base
      close(g.line.x1, 0.5 * W);
      close(g.line.y1, 0.5 * H);
      sizes.push(Math.hypot(g.head[1][0] - g.head[2][0], g.head[1][1] - g.head[2][1]));
      // the head is symmetric about the line direction: base midpoint == line end
      close((g.head[1][0] + g.head[2][0]) / 2, g.line.x2);
      close((g.head[1][1] + g.head[2][1]) / 2, g.line.y2);
    }
    for (const s of sizes) close(s, sizes[0]); // same head width whatever the direction
    close(sizes[0], 12 * 1.2); // 12pt head length, base = 2 * 0.6 * 12
  });

  it('shrinks the head on very short arrows and survives a zero-length arrow', () => {
    const short = computeArrowGeometry({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.5 }, 600, 800, 3);
    const headLen = Math.hypot(short.head[0][0] - short.line.x2, short.head[0][1] - short.line.y2);
    expect(headLen).toBeLessThan(3);

    const zero = computeArrowGeometry({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }, 600, 800, 3);
    for (const [x, y] of zero.head) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});

describe('resizing a picture', () => {
  const picture = { x: 0.2, y: 0.2, width: 0.3, height: 0.1, imageDataUrl: 'data:image/png;base64,' };
  const shape = ({ width, height }: { width?: number; height?: number }) => width! / height!;

  it('keeps its shape, whichever way the corner is dragged', () => {
    for (const [w, h] of [
      [0.6, 0.11],
      [0.31, 0.3],
      [0.15, 0.09],
      [0.05, 0.1],
    ]) {
      expect(shape(resizeAnnotationPatch(picture, w, h))).toBeCloseTo(3);
    }
    expect(resizeAnnotationPatch(picture, 0.6, 0.11).width).toBeCloseTo(0.6);
  });

  it('never jumps while the corner is dragged across', () => {
    const at = (step: number) => {
      const turn = (step / 360) * 2 * Math.PI;
      return resizeAnnotationPatch(picture, 0.3 + 0.1 * Math.cos(turn), 0.1 + 0.1 * Math.sin(turn)).width!;
    };
    for (let step = 0; step < 360; step++) expect(Math.abs(at(step + 1) - at(step))).toBeLessThan(0.01);
  });

  it('stops at the edge of the page, still in its shape', () => {
    const patch = resizeAnnotationPatch(picture, 2, 2);
    expect(patch.width).toBeCloseTo(0.8);
    expect(shape(patch)).toBeCloseTo(3);
  });
});
