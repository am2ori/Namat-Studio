import { describe, expect, it } from 'vitest';
import { boxOfShape, placeInView } from '../../src/services/markPlacement';

const page = { left: 0, top: -600, width: 400, height: 1000 };
const view = { left: 0, top: 0, width: 400, height: 200 };

describe('where a new mark goes', () => {
  it('is the middle of the part of the page on the screen', () => {
    // The screen shows 0.6 to 0.8 of the page.
    const at = placeInView(page, view, 0.5, 0.1);
    expect(at.x).toBeCloseTo(0.25);
    expect(at.y).toBeCloseTo(0.65);
  });

  it('starts where that part starts when it is smaller than the mark', () => {
    expect(placeInView(page, view, 0.5, 0.3).y).toBeCloseTo(0.6);
    const zoomed = { left: -1000, top: 0, width: 2000, height: 1000 };
    expect(placeInView(zoomed, view, 0.5, 0.1).x).toBeCloseTo(0.5);
  });

  it('never leaves the page', () => {
    expect(placeInView({ ...page, top: -900 }, view, 0.5, 0.3).y).toBeCloseTo(0.7);
  });

  it('has the shape of its picture', () => {
    const sheet = { width: 600, height: 800 };
    const wide = boxOfShape({ width: 600, height: 200 }, sheet, 0.3);
    expect((wide.width * sheet.width) / (wide.height * sheet.height)).toBeCloseTo(3);
    const tall = boxOfShape({ width: 100, height: 1000 }, sheet, 0.3);
    expect(tall.height).toBeCloseTo(0.4);
    expect((tall.width * sheet.width) / (tall.height * sheet.height)).toBeCloseTo(0.1);
  });
});
