import { describe, expect, it } from 'vitest';
import { TILE_SIDE, tilesFor } from '../../src/services/overlayTiles';
import { MAX_CANVAS_PIXELS, scaleWithin } from '../../src/services/canvasLimit';

const overlap = (tiles: ReturnType<typeof tilesFor>) =>
  tiles.some((a, i) =>
    tiles.some(
      (b, j) =>
        i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    )
  );

describe('the tiles of a page’s marks', () => {
  it('cover only what has something on it', () => {
    expect(tilesFor([{ x: 100, y: 100, width: 20, height: 20 }], 14173, 14173, 2.5)).toEqual([
      { x: 250, y: 250, width: 50, height: 50 },
    ]);
    expect(tilesFor([], 600, 800, 2.5)).toEqual([]);
  });

  it('never lie on one another, also where areas do, and none is larger than a canvas can hold', () => {
    const tiles = tilesFor(
      [
        { x: 0, y: 0, width: 100, height: 100 },
        { x: 300, y: 300, width: 100, height: 100 },
        { x: 90, y: 90, width: 250, height: 250 },
        { x: -50, y: 2000, width: 20_000, height: 2000 },
      ],
      14173,
      14173,
      2.5
    );
    expect(overlap(tiles)).toBe(false);
    for (const tile of tiles) {
      expect(tile.width).toBeLessThanOrEqual(TILE_SIDE);
      expect(tile.height).toBeLessThanOrEqual(TILE_SIDE);
      expect(tile.x).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('the largest canvas', () => {
  it('is not passed, whatever scale is wanted', () => {
    const scale = scaleWithin(2384, 1684, 300 / 72); // an A1 plan at the printer's resolution
    expect(2384 * scale * 1684 * scale).toBeLessThanOrEqual(MAX_CANVAS_PIXELS + 1);
    expect(scaleWithin(595, 842, 2.5)).toBe(2.5);
  });
});
