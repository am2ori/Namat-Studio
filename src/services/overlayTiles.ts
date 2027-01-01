/**
 * The parts of a page that have something of ours on them, cut into tiles that a canvas can hold. Only these are drawn:
 * a page of five metres with one tick costs one small picture.
 */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * No side of a tile is longer, in pixels. Pages up to A3 stay in one piece: where two tiles meet, some programs show a
 * fine line across a highlight or a watermark.
 */
export const TILE_SIDE = 3000;

const touch = (a: Area, b: Area) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const around = (a: Area, b: Area): Area => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

/**
 * Tiles, in whole pixels of a picture at `scale`, that cover the areas (given in page points). No two lie on one
 * another: what is half transparent would be laid on twice there.
 */
export function tilesFor(areas: Area[], pageWidth: number, pageHeight: number, scale: number): Area[] {
  const [right, bottom] = [Math.ceil(pageWidth * scale), Math.ceil(pageHeight * scale)];
  const merged: Area[] = [];
  for (const area of areas) {
    const x = Math.max(0, Math.floor(area.x * scale));
    const y = Math.max(0, Math.floor(area.y * scale));
    let next = {
      x,
      y,
      width: Math.min(right, Math.ceil((area.x + area.width) * scale)) - x,
      height: Math.min(bottom, Math.ceil((area.y + area.height) * scale)) - y,
    };
    if (next.width <= 0 || next.height <= 0) continue;
    for (let i = 0; i < merged.length; i++) {
      if (!touch(merged[i], next)) continue;
      next = around(merged[i], next);
      merged.splice(i, 1);
      i = -1; // what grew may now reach an earlier one
    }
    merged.push(next);
  }
  return merged.flatMap((area) => {
    const tiles: Area[] = [];
    for (let y = area.y; y < area.y + area.height; y += TILE_SIDE) {
      for (let x = area.x; x < area.x + area.width; x += TILE_SIDE) {
        tiles.push({
          x,
          y,
          width: Math.min(TILE_SIDE, area.x + area.width - x),
          height: Math.min(TILE_SIDE, area.y + area.height - y),
        });
      }
    }
    return tiles;
  });
}
