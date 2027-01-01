/** On phones and tablets the automatic zoom goes as low as the pages need; the computer keeps its numbers. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitScaleForWidth, pinchScale, widthToFit } from '../../src/hooks/useViewport';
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
  });
  it('makes room for the widest page that is shown', () => {
    const widths = [A4, A4, 1190, 300];
    expect(widthToFit(widths, 'continuous', 1)).toBe(1190);
    expect(widthToFit(widths, 'single', 4)).toBe(300);
    expect(widthToFit(widths, 'two-page', 4)).toBe(745);
    expect(widthToFit([A4], 'two-page', 1)).toBe(A4);
  });
  it('never makes the page larger when it is pinched smaller', () => {
    expect(pinchScale(0.24, 100, 80, 0.24)).toBe(0.24);
    expect(pinchScale(0.6, 100, 10, 0.24)).toBe(0.24);
  });
});
