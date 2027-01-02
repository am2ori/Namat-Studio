/** On phones and tablets the automatic zoom goes as low as the pages need; the computer keeps its numbers. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fitScaleForWidth,
  pinchScale,
  typicalWidth,
  wideShare,
  widthToFit,
  highestScale,
} from '../../src/hooks/useViewport';
import { sanitizePrefs } from '../../src/services/viewPrefs';

const A4 = 595.28;
const pair = () => fitScaleForWidth(A4, 'two-page', 320, 320);
const kept = () => sanitizePrefs({ viewMode: 'two-page', zoomMode: 'custom', scale: 0.2 })?.scale;

afterEach(() => vi.unstubAllGlobals());

describe('fit', () => {
  it('stops at the smallest zoom on the computer', () => {
    expect(pair()).toBe(0.35);
    expect(kept()).toBe(0.35);
  });
  it('fits on a phone, rounded down, and what was kept stays as small', () => {
    vi.stubGlobal('__MOBILE__', true);
    const scale = pair();
    expect(scale).toBe(0.23);
    // Two pages and the gap between them, which is the same at every zoom.
    expect(scale * 2 * A4 + 16).toBeLessThanOrEqual(300);
    expect(kept()).toBe(0.2);
    // And what went further than the usual end, for a wide page among others, is not made smaller.
    expect(sanitizePrefs({ viewMode: 'continuous', zoomMode: 'custom', scale: 10 })?.scale).toBe(10);
  });
  it('goes by the width that most pages have, and by what is shown page by page', () => {
    const widths = [A4, A4, 1190, 300];
    expect(widthToFit(widths, 'continuous', 1)).toBe(A4);
    expect(widthToFit(widths, 'single', 4)).toBe(300);
    expect(widthToFit(widths, 'two-page', 4)).toBe(745);
    expect(widthToFit([A4], 'two-page', 1)).toBe(A4);
  });
  it('draws only a page wider than most smaller, to the same width', () => {
    const typical = typicalWidth([A4, 2384, A4]);
    expect(typical).toBe(A4);
    expect(2384 * wideShare(2384, typical)).toBeCloseTo(A4);
    expect(wideShare(A4, typical)).toBe(1);
    expect(wideShare(300, typical)).toBe(1);
    expect(typicalWidth([2384, 2384, A4])).toBe(2384);
    expect(typicalWidth([A4, 2384])).toBe(A4);
  });
  it('goes further in the continuous view, until a wide page is as large as alone', () => {
    const end = highestScale([A4, 2384, A4], 'continuous');
    expect(end * 2384 * wideShare(2384, A4)).toBeCloseTo(2.6 * 2384);
    expect(highestScale([A4, 2384, A4], 'single')).toBe(2.6);
    expect(highestScale([A4, A4], 'continuous')).toBe(2.6);
    expect(highestScale(null, 'continuous')).toBe(2.6);
    expect(pinchScale(2, 10, 1000, 0.35, end)).toBeCloseTo(end, 1);
  });
  it('never makes the page larger when it is pinched smaller', () => {
    expect(pinchScale(0.24, 100, 80, 0.24)).toBe(0.24);
    expect(pinchScale(0.6, 100, 10, 0.24)).toBe(0.24);
  });
});
