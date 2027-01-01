import { describe, expect, it } from 'vitest';
import { clearOf } from '../../src/services/markPlacement';

const size = { width: 0.3, height: 0.1 };
const at = (x: number, y: number) => ({ x, y, ...size });

describe('a new mark beside the one in its place', () => {
  it('stays where nothing has its middle', () => {
    expect(clearOf({ x: 0.35, y: 0.45 }, size, [at(0.35, 0.47)])).toEqual({ x: 0.35, y: 0.45 });
  });

  it('goes lower and to the side, again until free', () => {
    const first = clearOf({ x: 0.35, y: 0.45 }, size, [at(0.35, 0.45)]);
    expect(first.x).toBeCloseTo(0.38);
    expect(first.y).toBeCloseTo(0.48);
    const second = clearOf({ x: 0.35, y: 0.45 }, size, [at(0.35, 0.45), at(first.x, first.y)]);
    expect(second.x).toBeCloseTo(0.41);
    expect(second.y).toBeCloseTo(0.51);
  });

  it('goes by the middle, whatever the sizes', () => {
    const small = { width: 0.06, height: 0.05 };
    expect(clearOf({ x: 0.47, y: 0.475 }, small, [at(0.35, 0.45)]).x).toBeCloseTo(0.5);
  });

  it('stays inside the page', () => {
    const others = [at(0.7, 0.9)];
    const place = clearOf({ x: 0.7, y: 0.9 }, size, others);
    expect(place).not.toEqual({ x: 0.7, y: 0.9 });
    expect(place.x).toBeLessThanOrEqual(0.7);
    expect(place.y).toBeLessThanOrEqual(0.9);
    expect(place.x).toBeGreaterThanOrEqual(0);
    // A mark as large as the page has nowhere to go.
    const page = { width: 1, height: 1 };
    expect(clearOf({ x: 0, y: 0 }, page, [{ x: 0, y: 0, ...page }])).toEqual({ x: 0, y: 0 });
  });
});
